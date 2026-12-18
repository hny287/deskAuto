//! Everything DeskAuto keeps on the Mac, in one SQLite file (spec 7.1, 7.2, 7.4, 8): sessions and their events (in
//! the server's `SessionEvent` shape, so uploads are a straight copy), pictures as files, long-term notes, full-text
//! search over notes and sessions (FTS5), settings, per-app profiles and the step cache. The activity log is a plain
//! file next to it, readable without the app.

use crate::cache::{similar, CacheEntry, CacheKey, Fingerprint, EXPIRE_MS};
use rusqlite::{params, Connection, OptionalExtension};
use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Mutex;

pub const SCHEMA: i32 = 2;
pub const DAY_MS: i64 = 24 * 3600 * 1000;
pub const HISTORY_DAYS: i64 = 30;
pub const PICTURES_PER_SESSION: usize = 300;

pub type Result<T> = std::result::Result<T, String>;

fn e(x: impl std::fmt::Display) -> String {
    x.to_string()
}

pub struct Store {
    conn: Mutex<Connection>,
    dir: PathBuf,
    seq: AtomicU64,
}

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
pub struct NewSession {
    pub text: String,
    pub app: String,
    /// local | phone | mcp
    pub source: String,
    /// "Claude", "ChatGPT" for MCP tasks
    pub client: Option<String>,
    /// do | show | confirm
    pub mode: String,
    pub started: i64,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct SessionRow {
    pub id: String,
    pub text: String,
    pub app: String,
    pub source: String,
    pub client: Option<String>,
    pub mode: String,
    pub outcome: Option<String>,
    pub started: i64,
    pub ended: Option<i64>,
    pub steps: i64,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct SessionFull {
    pub row: SessionRow,
    pub events: Vec<Value>,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Filter {
    #[default]
    All,
    Done,
    Mcp,
    Guide,
    Stopped,
}

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
pub struct HistoryQuery {
    #[serde(default)]
    pub filter: Filter,
    pub text: Option<String>,
    pub app: Option<String>,
    pub since: Option<i64>,
    pub until: Option<i64>,
    pub limit: Option<u32>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Hit {
    /// note | session
    pub kind: String,
    pub reference: String,
    pub snippet: String,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct PruneStats {
    pub sessions: usize,
    pub pictures: usize,
    pub cache: usize,
}

/// ms since the epoch → "2026-12-18T19:37:40.123Z"
pub fn iso(ms: i64) -> String {
    let (secs, milli) = (ms.div_euclid(1000), ms.rem_euclid(1000));
    let (days, rem) = (secs.div_euclid(86400), secs.rem_euclid(86400));
    // civil from days (Howard Hinnant)
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let y = yoe + era * 400 + if m <= 2 { 1 } else { 0 };
    format!("{y:04}-{m:02}-{d:02}T{:02}:{:02}:{:02}.{milli:03}Z", rem / 3600, rem % 3600 / 60, rem % 60)
}

pub fn now_ms() -> i64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis() as i64).unwrap_or(0)
}

const MIGRATION_1: &str = "
CREATE TABLE IF NOT EXISTS sessions (id TEXT PRIMARY KEY, text TEXT NOT NULL, app TEXT NOT NULL, source TEXT NOT NULL, client TEXT,
  mode TEXT NOT NULL, outcome TEXT, started INTEGER NOT NULL, ended INTEGER, steps INTEGER NOT NULL DEFAULT 0);
CREATE INDEX IF NOT EXISTS sessions_started ON sessions(started);
CREATE TABLE IF NOT EXISTS events (session TEXT NOT NULL, seq INTEGER NOT NULL, json TEXT NOT NULL, picture TEXT, PRIMARY KEY (session, seq));
CREATE TABLE IF NOT EXISTS notes (id INTEGER PRIMARY KEY CHECK (id = 1), md TEXT NOT NULL);
CREATE VIRTUAL TABLE IF NOT EXISTS search USING fts5(kind UNINDEXED, ref UNINDEXED, body);
CREATE TABLE IF NOT EXISTS settings (k TEXT PRIMARY KEY, v TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS profiles (bundle TEXT PRIMARY KEY, json TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS cache (bundle TEXT NOT NULL, version TEXT NOT NULL, window_kind TEXT NOT NULL, wording TEXT NOT NULL,
  find TEXT NOT NULL, fingerprint TEXT NOT NULL, last_used INTEGER NOT NULL, hits INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (bundle, version, window_kind, wording));
";

const MIGRATION_2: &str = "
CREATE TABLE IF NOT EXISTS uploads (id INTEGER PRIMARY KEY AUTOINCREMENT, json TEXT NOT NULL, at INTEGER NOT NULL);
";

fn row(r: &rusqlite::Row) -> rusqlite::Result<SessionRow> {
    Ok(SessionRow {
        id: r.get(0)?,
        text: r.get(1)?,
        app: r.get(2)?,
        source: r.get(3)?,
        client: r.get(4)?,
        mode: r.get(5)?,
        outcome: r.get(6)?,
        started: r.get(7)?,
        ended: r.get(8)?,
        steps: r.get(9)?,
    })
}
const COLS: &str = "id, text, app, source, client, mode, outcome, started, ended, steps";

impl Store {
    pub fn open(dir: &Path) -> Result<Self> {
        std::fs::create_dir_all(dir.join("pictures")).map_err(e)?;
        let conn = Connection::open(dir.join("deskauto.db")).map_err(e)?;
        conn.execute_batch("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;").map_err(e)?;
        let v: i32 = conn.query_row("PRAGMA user_version", [], |r| r.get(0)).map_err(e)?;
        if v < 1 {
            conn.execute_batch(MIGRATION_1).map_err(e)?;
        }
        if v < 2 {
            conn.execute_batch(MIGRATION_2).map_err(e)?;
        }
        if v < SCHEMA {
            conn.execute_batch(&format!("PRAGMA user_version = {SCHEMA}")).map_err(e)?;
        }
        Ok(Store { conn: Mutex::new(conn), dir: dir.to_path_buf(), seq: AtomicU64::new(0) })
    }

    pub fn schema_version(&self) -> Result<i32> {
        self.conn.lock().unwrap().query_row("PRAGMA user_version", [], |r| r.get(0)).map_err(e)
    }

    fn new_id(&self, ms: i64) -> String {
        let n = self.seq.fetch_add(1, Ordering::SeqCst);
        format!("{:012x}{:04x}{:04x}", ms, std::process::id() & 0xffff, n & 0xffff)
    }

    pub fn session_new(&self, s: &NewSession) -> Result<String> {
        let id = self.new_id(if s.started > 0 { s.started } else { now_ms() });
        let c = self.conn.lock().unwrap();
        c.execute(
            "INSERT INTO sessions (id, text, app, source, client, mode, started) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
            params![id, s.text, s.app, s.source, s.client, s.mode, s.started],
        )
        .map_err(e)?;
        c.execute("INSERT INTO search (kind, ref, body) VALUES ('session', ?1, ?2)", params![id, s.text]).map_err(e)?;
        Ok(id)
    }

    /// Append one event; `seq`, `at` (from a numeric `at` in ms, else now) and, with a picture, `screenshotId` are
    /// filled in here.
    pub fn step_save(&self, session: &str, event: &Value, picture: Option<&[u8]>) -> Result<u64> {
        let c = self.conn.lock().unwrap();
        let seq: u64 = c.query_row("SELECT COALESCE(MAX(seq), 0) + 1 FROM events WHERE session = ?1", params![session], |r| r.get(0)).map_err(e)?;
        let mut ev = event.clone();
        let obj = ev.as_object_mut().ok_or("an event is a JSON object")?;
        obj.insert("seq".into(), json!(seq));
        c.query_row("SELECT 1 FROM sessions WHERE id = ?1", params![session], |_| Ok(())).map_err(|_| "no such session")?;
        let at = obj.get("at").and_then(|v| v.as_i64()).unwrap_or_else(now_ms);
        obj.insert("at".into(), json!(iso(at)));
        let mut file = None;
        if let Some(png) = picture {
            let name = format!("{session}-{seq}.png");
            std::fs::write(self.dir.join("pictures").join(&name), png).map_err(e)?;
            obj.insert("screenshotId".into(), json!(name));
            file = Some(name);
        }
        let is_step = obj.get("type").and_then(|t| t.as_str()) == Some("tool_result");
        let text = ["delta", "text", "summary", "question"].iter().filter_map(|k| obj.get(*k).and_then(|v| v.as_str())).collect::<Vec<_>>().join(" ");
        c.execute("INSERT INTO events (session, seq, json, picture) VALUES (?1, ?2, ?3, ?4)", params![session, seq, ev.to_string(), file]).map_err(e)?;
        if is_step {
            c.execute("UPDATE sessions SET steps = steps + 1 WHERE id = ?1", params![session]).map_err(e)?;
        }
        if !text.trim().is_empty() {
            c.execute("INSERT INTO search (kind, ref, body) VALUES ('session', ?1, ?2)", params![session, text]).map_err(e)?;
        }
        Ok(seq)
    }

    pub fn picture_path(&self, id: &str) -> Option<PathBuf> {
        let p = self.dir.join("pictures").join(id);
        (!id.contains('/') && p.exists()).then_some(p)
    }

    pub fn session_end(&self, id: &str, outcome: &str, at: i64) -> Result<()> {
        self.conn.lock().unwrap().execute("UPDATE sessions SET outcome = ?2, ended = ?3 WHERE id = ?1", params![id, outcome, at]).map_err(e)?;
        Ok(())
    }

    pub fn sessions(&self, q: &HistoryQuery) -> Result<Vec<SessionRow>> {
        let mut sql = format!("SELECT {COLS} FROM sessions WHERE 1 = 1");
        let mut args: Vec<Box<dyn rusqlite::ToSql>> = vec![];
        match q.filter {
            Filter::All => {}
            Filter::Done => sql += " AND outcome = 'done'",
            Filter::Mcp => sql += " AND source = 'mcp'",
            Filter::Guide => sql += " AND mode = 'show'",
            Filter::Stopped => sql += " AND outcome = 'stopped'",
        }
        if let Some(t) = q.text.as_deref().filter(|t| !t.trim().is_empty()) {
            sql += " AND id IN (SELECT ref FROM search WHERE kind = 'session' AND search MATCH ?)";
            args.push(Box::new(fts_query(t)));
        }
        if let Some(a) = &q.app {
            sql += " AND app = ?";
            args.push(Box::new(a.clone()));
        }
        if let Some(s) = q.since {
            sql += " AND started >= ?";
            args.push(Box::new(s));
        }
        if let Some(u) = q.until {
            sql += " AND started < ?";
            args.push(Box::new(u));
        }
        sql += &format!(" ORDER BY started DESC LIMIT {}", q.limit.unwrap_or(200));
        let c = self.conn.lock().unwrap();
        let mut st = c.prepare(&sql).map_err(e)?;
        let rows = st.query_map(rusqlite::params_from_iter(args.iter().map(|b| b.as_ref())), row).map_err(e)?;
        rows.collect::<rusqlite::Result<Vec<_>>>().map_err(e)
    }

    pub fn session(&self, id: &str) -> Result<SessionFull> {
        let c = self.conn.lock().unwrap();
        let r = c.query_row(&format!("SELECT {COLS} FROM sessions WHERE id = ?1"), params![id], row).map_err(|_| format!("no session {id}"))?;
        let mut st = c.prepare("SELECT json FROM events WHERE session = ?1 ORDER BY seq").map_err(e)?;
        let events = st
            .query_map(params![id], |r| r.get::<_, String>(0))
            .map_err(e)?
            .filter_map(|j| j.ok().and_then(|j| serde_json::from_str(&j).ok()))
            .collect();
        Ok(SessionFull { row: r, events })
    }

    pub fn session_delete(&self, id: &str) -> Result<()> {
        let c = self.conn.lock().unwrap();
        self.drop_session(&c, id)
    }

    fn drop_session(&self, c: &Connection, id: &str) -> Result<()> {
        let mut st = c.prepare("SELECT picture FROM events WHERE session = ?1 AND picture IS NOT NULL").map_err(e)?;
        let files: Vec<String> = st.query_map(params![id], |r| r.get(0)).map_err(e)?.filter_map(|x| x.ok()).collect();
        for f in files {
            let _ = std::fs::remove_file(self.dir.join("pictures").join(f));
        }
        c.execute("DELETE FROM events WHERE session = ?1", params![id]).map_err(e)?;
        c.execute("DELETE FROM search WHERE kind = 'session' AND ref = ?1", params![id]).map_err(e)?;
        c.execute("DELETE FROM sessions WHERE id = ?1", params![id]).map_err(e)?;
        Ok(())
    }

    pub fn notes_get(&self) -> Result<String> {
        Ok(self.conn.lock().unwrap().query_row("SELECT md FROM notes WHERE id = 1", [], |r| r.get(0)).optional().map_err(e)?.unwrap_or_default())
    }

    pub fn notes_set(&self, md: &str) -> Result<()> {
        let c = self.conn.lock().unwrap();
        c.execute("INSERT INTO notes (id, md) VALUES (1, ?1) ON CONFLICT(id) DO UPDATE SET md = excluded.md", params![md]).map_err(e)?;
        c.execute("DELETE FROM search WHERE kind = 'note'", []).map_err(e)?;
        for line in md.lines().filter(|l| !l.trim().is_empty()) {
            c.execute("INSERT INTO search (kind, ref, body) VALUES ('note', 'notes', ?1)", params![line]).map_err(e)?;
        }
        Ok(())
    }

    pub fn memory_search(&self, q: &str, limit: usize) -> Result<Vec<Hit>> {
        let c = self.conn.lock().unwrap();
        let mut st = c.prepare("SELECT kind, ref, snippet(search, 2, '', '', '…', 12) FROM search WHERE search MATCH ?1 ORDER BY rank LIMIT ?2").map_err(e)?;
        let rows = st.query_map(params![fts_query(q), limit as i64], |r| Ok(Hit { kind: r.get(0)?, reference: r.get(1)?, snippet: r.get(2)? })).map_err(e)?;
        rows.collect::<rusqlite::Result<Vec<_>>>().map_err(e)
    }

    pub fn setting<T: DeserializeOwned>(&self, k: &str) -> Result<Option<T>> {
        let v: Option<String> = self.conn.lock().unwrap().query_row("SELECT v FROM settings WHERE k = ?1", params![k], |r| r.get(0)).optional().map_err(e)?;
        v.map(|v| serde_json::from_str(&v).map_err(e)).transpose()
    }

    pub fn set_setting<T: Serialize>(&self, k: &str, v: &T) -> Result<()> {
        let j = serde_json::to_string(v).map_err(e)?;
        self.conn.lock().unwrap().execute("INSERT INTO settings (k, v) VALUES (?1, ?2) ON CONFLICT(k) DO UPDATE SET v = excluded.v", params![k, j]).map_err(e)?;
        Ok(())
    }

    pub fn profile(&self, bundle: &str) -> Result<Option<Value>> {
        let v: Option<String> = self.conn.lock().unwrap().query_row("SELECT json FROM profiles WHERE bundle = ?1", params![bundle], |r| r.get(0)).optional().map_err(e)?;
        v.map(|v| serde_json::from_str(&v).map_err(e)).transpose()
    }

    pub fn set_profile(&self, bundle: &str, v: &Value) -> Result<()> {
        self.conn
            .lock()
            .unwrap()
            .execute("INSERT INTO profiles (bundle, json) VALUES (?1, ?2) ON CONFLICT(bundle) DO UPDATE SET json = excluded.json", params![bundle, v.to_string()])
            .map_err(e)?;
        Ok(())
    }

    /// Append a line to the activity log (spec 10), with its time.
    pub fn log(&self, line: &str) -> Result<()> {
        let mut f = std::fs::OpenOptions::new().create(true).append(true).open(self.dir.join("activity.log")).map_err(e)?;
        writeln!(f, "{} {}", iso(now_ms()), line.replace('\n', " ")).map_err(e)
    }

    /// Retention (setting `history_days`, default 30), pictures beyond the newest 300 per session, and the cache's
    /// expired entries.
    pub fn prune(&self, now: i64) -> Result<PruneStats> {
        let days: i64 = self.setting("history_days")?.unwrap_or(HISTORY_DAYS);
        let c = self.conn.lock().unwrap();
        let mut stats = PruneStats::default();
        let old: Vec<String> = {
            let mut st = c.prepare("SELECT id FROM sessions WHERE started < ?1").map_err(e)?;
            let v = st.query_map(params![now - days * DAY_MS], |r| r.get(0)).map_err(e)?.filter_map(|x| x.ok()).collect();
            v
        };
        for id in &old {
            self.drop_session(&c, id)?;
        }
        stats.sessions = old.len();
        let crowded: Vec<(String, i64)> = {
            let mut st = c.prepare("SELECT session, COUNT(*) FROM events WHERE picture IS NOT NULL GROUP BY session HAVING COUNT(*) > ?1").map_err(e)?;
            let v = st.query_map(params![PICTURES_PER_SESSION as i64], |r| Ok((r.get(0)?, r.get(1)?))).map_err(e)?.filter_map(|x| x.ok()).collect();
            v
        };
        for (s, n) in crowded {
            let extra = n - PICTURES_PER_SESSION as i64;
            let gone: Vec<(i64, String, String)> = {
                let mut st = c.prepare("SELECT seq, picture, json FROM events WHERE session = ?1 AND picture IS NOT NULL ORDER BY seq LIMIT ?2").map_err(e)?;
                let v = st.query_map(params![s, extra], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?))).map_err(e)?.filter_map(|x| x.ok()).collect();
                v
            };
            for (seq, file, j) in gone {
                let _ = std::fs::remove_file(self.dir.join("pictures").join(&file));
                let mut v: Value = serde_json::from_str(&j).map_err(e)?;
                if let Some(o) = v.as_object_mut() {
                    o.remove("screenshotId");
                }
                c.execute("UPDATE events SET picture = NULL, json = ?3 WHERE session = ?1 AND seq = ?2", params![s, seq, v.to_string()]).map_err(e)?;
                stats.pictures += 1;
            }
        }
        stats.cache = c.execute("DELETE FROM cache WHERE last_used < ?1", params![now - EXPIRE_MS]).map_err(e)?;
        Ok(stats)
    }

    pub fn cache_lookup(&self, k: &CacheKey, fp: &Fingerprint, now: i64) -> Result<Option<CacheEntry>> {
        let c = self.conn.lock().unwrap();
        let got: Option<(String, String, i64, u32)> = c
            .query_row(
                "SELECT find, fingerprint, last_used, hits FROM cache WHERE bundle = ?1 AND version = ?2 AND window_kind = ?3 AND wording = ?4",
                params![k.bundle, k.version, k.window_kind, k.wording],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
            )
            .optional()
            .map_err(e)?;
        let Some((find, f, last, hits)) = got else { return Ok(None) };
        if now - last > EXPIRE_MS {
            c.execute("DELETE FROM cache WHERE bundle = ?1 AND version = ?2 AND window_kind = ?3 AND wording = ?4", params![k.bundle, k.version, k.window_kind, k.wording]).map_err(e)?;
            return Ok(None);
        }
        let fingerprint: Fingerprint = serde_json::from_str(&f).map_err(e)?;
        if similar(&fingerprint, fp) < crate::cache::CACHE_MIN_SIMILARITY {
            return Ok(None);
        }
        c.execute(
            "UPDATE cache SET last_used = ?5, hits = hits + 1 WHERE bundle = ?1 AND version = ?2 AND window_kind = ?3 AND wording = ?4",
            params![k.bundle, k.version, k.window_kind, k.wording, now],
        )
        .map_err(e)?;
        Ok(Some(CacheEntry { key: k.clone(), find: serde_json::from_str(&find).map_err(e)?, fingerprint, last_used: now, hits: hits + 1 }))
    }

    pub fn cache_record(&self, x: &CacheEntry) -> Result<()> {
        let k = &x.key;
        self.conn
            .lock()
            .unwrap()
            .execute(
                "INSERT INTO cache (bundle, version, window_kind, wording, find, fingerprint, last_used, hits) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)
                 ON CONFLICT(bundle, version, window_kind, wording) DO UPDATE SET find = excluded.find, fingerprint = excluded.fingerprint, last_used = excluded.last_used",
                params![k.bundle, k.version, k.window_kind, k.wording, serde_json::to_string(&x.find).map_err(e)?, serde_json::to_string(&x.fingerprint).map_err(e)?, x.last_used, x.hits],
            )
            .map_err(e)?;
        Ok(())
    }

    pub fn cache_clear(&self, bundle: Option<&str>) -> Result<()> {
        let c = self.conn.lock().unwrap();
        match bundle {
            Some(b) => c.execute("DELETE FROM cache WHERE bundle = ?1", params![b]),
            None => c.execute("DELETE FROM cache", []),
        }
        .map_err(e)?;
        Ok(())
    }

    /// Queue a message for the DeskAuto server (sent in order when linked; kept across restarts).
    pub fn upload_push(&self, m: &Value) -> Result<()> {
        self.conn.lock().unwrap().execute("INSERT INTO uploads (json, at) VALUES (?1, ?2)", params![m.to_string(), now_ms()]).map_err(e)?;
        Ok(())
    }
    /// The oldest queued messages: (id, message).
    pub fn upload_peek(&self, n: usize) -> Result<Vec<(i64, Value)>> {
        let c = self.conn.lock().unwrap();
        let mut st = c.prepare("SELECT id, json FROM uploads ORDER BY id LIMIT ?1").map_err(e)?;
        let rows = st.query_map(params![n as i64], |r| Ok((r.get::<_, i64>(0)?, r.get::<_, String>(1)?))).map_err(e)?;
        Ok(rows.filter_map(|x| x.ok()).filter_map(|(i, j)| serde_json::from_str(&j).ok().map(|v| (i, v))).collect())
    }
    pub fn upload_done(&self, id: i64) -> Result<()> {
        self.conn.lock().unwrap().execute("DELETE FROM uploads WHERE id = ?1", params![id]).map_err(e)?;
        Ok(())
    }

    /// (entries, total hits)
    pub fn cache_stats(&self) -> Result<(u64, u64)> {
        self.conn.lock().unwrap().query_row("SELECT COUNT(*), COALESCE(SUM(hits), 0) FROM cache", [], |r| Ok((r.get(0)?, r.get(1)?))).map_err(e)
    }
}

/// Words as an FTS5 query: each quoted (so punctuation is literal), all required.
fn fts_query(q: &str) -> String {
    q.split_whitespace().map(|w| format!("\"{}\"", w.replace('"', ""))).collect::<Vec<_>>().join(" ")
}
