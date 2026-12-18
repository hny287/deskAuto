use deskauto_core::store::{Filter, HistoryQuery, NewSession, Store, DAY_MS};
use serde_json::json;

fn tmp() -> (tempdir::Dir, Store) {
    let d = tempdir::Dir::new();
    let s = Store::open(&d.0).unwrap();
    (d, s)
}

mod tempdir {
    pub struct Dir(pub std::path::PathBuf);
    impl Dir {
        pub fn new() -> Self {
            static N: std::sync::atomic::AtomicU32 = std::sync::atomic::AtomicU32::new(0);
            let p = std::env::temp_dir().join(format!("deskauto-store-{}-{}", std::process::id(), N.fetch_add(1, std::sync::atomic::Ordering::SeqCst)));
            std::fs::create_dir_all(&p).unwrap();
            Dir(p)
        }
    }
    impl Drop for Dir {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.0);
        }
    }
}

fn session(s: &Store, text: &str, source: &str, mode: &str, at: i64) -> String {
    s.session_new(&NewSession { text: text.into(), app: "Notes".into(), source: source.into(), client: None, mode: mode.into(), started: at }).unwrap()
}

#[test]
fn migrations_idempotent() {
    let d = tempdir::Dir::new();
    Store::open(&d.0).unwrap();
    let s = Store::open(&d.0).unwrap();
    assert_eq!(s.schema_version().unwrap(), deskauto_core::store::SCHEMA);
}
#[test]
fn session_roundtrip_in_event_shape() {
    let (_d, s) = tmp();
    let id = session(&s, "Export my Q4 note", "local", "do", 1_000);
    let ev = json!({"at": 1_500, "type": "tool_result", "callId": "c1", "ok": true, "summary": "clicked Export → sheet \"Save\" opened", "timing": {"act": 12}});
    s.step_save(&id, &ev, Some(b"PNG")).unwrap();
    s.session_end(&id, "done", 2_000).unwrap();
    let f = s.session(&id).unwrap();
    assert_eq!(f.events.len(), 1);
    let got = &f.events[0];
    assert_eq!(got["type"], "tool_result");
    assert_eq!(got["summary"], ev["summary"]);
    assert_eq!(got["seq"], 1);
    assert_eq!(got["at"], "1970-01-01T00:00:01.500Z");
    assert!(got["screenshotId"].as_str().is_some(), "the picture is referenced");
    assert_eq!(f.row.outcome.as_deref(), Some("done"));
}
#[test]
fn history_filters_mcp_and_stopped() {
    let (_d, s) = tmp();
    let a = session(&s, "file downloads", "mcp", "do", 1);
    let b = session(&s, "rename screenshots", "local", "do", 2);
    let c = session(&s, "where is night shift", "local", "show", 3);
    s.session_end(&a, "done", 5).unwrap();
    s.session_end(&b, "stopped", 5).unwrap();
    s.session_end(&c, "done", 5).unwrap();
    let ids = |f| s.sessions(&HistoryQuery { filter: f, ..Default::default() }).unwrap().into_iter().map(|r| r.id).collect::<Vec<_>>();
    assert_eq!(ids(Filter::Mcp), vec![a.clone()]);
    assert_eq!(ids(Filter::Stopped), vec![b.clone()]);
    assert_eq!(ids(Filter::Guide), vec![c.clone()]);
    assert_eq!(ids(Filter::All), vec![c, b, a], "newest first");
    assert_eq!(s.sessions(&HistoryQuery { text: Some("downloads".into()), ..Default::default() }).unwrap().len(), 1);
}
#[test]
fn fts_finds_note_words() {
    let (_d, s) = tmp();
    s.notes_set("# Notes\nThe team list is in Mail › Team.\nPriya prefers mornings.").unwrap();
    let id = session(&s, "Book 30 minutes with Priya", "local", "do", 1);
    s.step_save(&id, &json!({"type": "text", "delta": "Booked Thursday 10:00"}), None).unwrap();
    let hits = s.memory_search("Priya", 10).unwrap();
    assert!(hits.iter().any(|h| h.kind == "note"));
    assert!(hits.iter().any(|h| h.kind == "session" && h.reference == id));
    assert!(s.memory_search("nonexistentword", 10).unwrap().is_empty());
    assert_eq!(s.notes_get().unwrap().lines().count(), 3);
}
#[test]
fn prune_keeps_300_pictures_and_30_days() {
    let (_d, s) = tmp();
    let now = 100 * DAY_MS;
    let old = session(&s, "old", "local", "do", now - 31 * DAY_MS);
    let new = session(&s, "new", "local", "do", now - DAY_MS);
    for i in 0..305 {
        s.step_save(&new, &json!({"type": "tool_result", "callId": format!("c{i}"), "ok": true, "summary": "x"}), Some(b"PNG")).unwrap();
    }
    let stats = s.prune(now).unwrap();
    assert_eq!(stats.sessions, 1);
    assert_eq!(stats.pictures, 5);
    assert!(s.session(&old).is_err());
    let f = s.session(&new).unwrap();
    assert_eq!(f.events.iter().filter(|e| e.get("screenshotId").is_some()).count(), 300);
    assert!(f.events[0].get("screenshotId").is_none(), "the oldest pictures go first");
}
#[test]
fn settings_roundtrip() {
    let (_d, s) = tmp();
    assert_eq!(s.setting::<u32>("history_days").unwrap(), None);
    s.set_setting("history_days", &14u32).unwrap();
    assert_eq!(s.setting::<u32>("history_days").unwrap(), Some(14));
}
#[test]
fn activity_log_appends() {
    let (d, s) = tmp();
    s.log("click [5] button \"Export\" in Notes → ok").unwrap();
    s.log("approval send: approved").unwrap();
    let text = std::fs::read_to_string(d.0.join("activity.log")).unwrap();
    assert_eq!(text.lines().count(), 2);
}
