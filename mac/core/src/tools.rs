//! The Mac tools (spec 6): their names, the call and result shapes shared with the TypeScript loop, and the
//! dispatcher. Every acting tool goes: guard → re-check → the safety rules (irreversible → approval) → act (the app's
//! own accessibility action first, then events, per mode) → settle → the result in words. Background "no change" asks
//! to escalate that one action to Drive; the answer is remembered per app.

use serde::{Deserialize, Serialize};
use serde_json::Value;

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct ToolCall {
    pub name: String,
    #[serde(default)]
    pub args: Value,
}

/// Tools that change something in an app. Refused in Show me; every one passes the guard, the re-check and the rules.
pub const ACTING: &[&str] = &[
    "mac_click", "mac_fill", "mac_type", "mac_paste", "mac_select", "mac_keys", "mac_scroll", "mac_hover", "mac_drag", "mac_menu", "mac_window", "mac_open", "mac_dialog", "mac_click_at", "mac_do",
    "mac_script", "mac_shell", "mac_files",
];

/// The highest-risk tier: off for remote and AI-app tasks unless allowed.
pub const TIER3: &[&str] = &["mac_script", "mac_shell", "mac_files"];

#[cfg(feature = "store")]
pub use dispatch_impl::*;

// A refusal is a whole ToolResult, returned once per call to the loop: boxing it buys nothing.
#[cfg(feature = "store")]
#[allow(clippy::result_large_err, clippy::too_many_arguments)]
mod dispatch_impl {
    use super::*;
    use serde_json::json;
    use crate::approvals::{ApprovalReq, ApprovalSettings, Approvals, Outcome};
    use crate::cache::{fingerprint, window_kind, CacheEntry, CacheKey, FindBy};
    use crate::clipboard::ClipGuard;
    use crate::elements::{recheck, ElementId, ElementMap, Recheck};
    use crate::guard::{guard, point_in_target, BlockedApps, Mode, RunCtx};
    use crate::lines::{render, Read, BUDGET_LINES};
    use crate::platform::{AppInfo, AxAction, Layer, OpenWhat, Platform, PlatformError, Posted, RawNode, Rect, ShotTarget, WindowId, WindowInfo};
    use crate::rules::{classify, ActKind, ActionDesc, Verdict};
    use crate::settle::{settle, RepeatGuard, RepeatSignal, Settle, SettleOpts};
    use crate::store::{now_ms, Store};
    use crate::typing::{plan_typing, verify_typed, Layout, TypePlan};
    use std::collections::{HashMap, HashSet};
    use std::path::PathBuf;
    use std::time::{Duration, Instant};

    #[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
    pub struct Timing {
        pub act_ms: u32,
        pub settle_ms: u32,
        pub look_ms: u32,
    }

    #[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
    pub struct ShotRef {
        pub id: String,
        pub media_type: String,
        pub data_b64: String,
        pub w: u32,
        pub h: u32,
    }

    #[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
    #[serde(tag = "need", rename_all = "snake_case")]
    pub enum Need {
        /// An irreversible action: approve it (countdown, chat, dialog or phone), then call again with `_approval`.
        Approval(ApprovalReq),
        /// Nothing happened in Background: ask once to bring the app forward, then call again with `_drive: true`.
        Escalate { app: String },
        /// Something only the user can do (a password, a system dialog).
        User { message: String },
        /// "Ask before each step": the person OKs this action (shown on screen), then call again with `_confirmed: true`.
        Confirm { what: String },
    }

    #[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
    pub struct ToolResult {
        pub ok: bool,
        pub text: String,
        pub timing: Timing,
        pub pointer: Option<(f64, f64)>,
        pub change: Option<String>,
        pub screenshot: Option<ShotRef>,
        pub needs: Option<Need>,
        /// Tool-specific extra fields (mac_do: how many steps ran).
        pub data: Option<Value>,
    }

    #[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
    #[serde(tag = "type", rename_all = "snake_case")]
    pub enum OverlayEvent {
        Glow { on: bool },
        Pointer { to: (f64, f64), click: bool },
        Ring { rect: Rect },
        Card { text: String, n: u32, t0_ms: i64 },
        Countdown { run: String, id: u64, secs: u8, summary: String, detail: String, at: Rect },
        Mark { id: String, style: String, rects: Vec<Rect>, text: Option<String>, n: Option<u32> },
        Clear,
        Hide,
    }

    struct ShotMeta {
        window: WindowId,
        frame: Option<Rect>,
        w: u32,
        h: u32,
        hash: u64,
    }

    /// One task's state across tool calls.
    pub struct Session {
        pub ctx: RunCtx,
        pub map: ElementMap,
        reads: HashMap<WindowId, (RawNode, Read)>,
        shots: HashMap<String, ShotMeta>,
        pub repeat: RepeatGuard,
        pub blocked: BlockedApps,
        pub approvals: Approvals,
        pub approval_settings: ApprovalSettings,
        pub overlay: Box<dyn Fn(OverlayEvent) + Send>,
        pub settle: SettleOpts,
        pub layout: Layout,
        /// Shell command prefixes the user allowed without asking.
        pub shell_allow: Vec<String>,
        /// Folders mac_files may touch.
        pub files_roots: Vec<PathBuf>,
        manual_ax: HashSet<i32>,
        marks: u32,
        pub read_budget: Duration,
        /// Set from outside (esc esc, Stop, the person taking over) without the session's lock: checked between steps.
        pub stop: std::sync::Arc<std::sync::atomic::AtomicBool>,
        /// The person's last own input (from the input tap): idle for 2 minutes means nobody is at the Mac.
        pub last_input: std::sync::Arc<std::sync::Mutex<Instant>>,
    }

    impl Session {
        pub fn new(ctx: RunCtx, overlay: Box<dyn Fn(OverlayEvent) + Send>) -> Self {
            Session {
                ctx,
                map: ElementMap::default(),
                reads: HashMap::new(),
                shots: HashMap::new(),
                repeat: RepeatGuard::default(),
                blocked: BlockedApps::default(),
                approvals: Approvals::default(),
                approval_settings: ApprovalSettings::default(),
                overlay,
                settle: SettleOpts::default(),
                layout: Layout::default(),
                shell_allow: vec![],
                files_roots: vec![],
                manual_ax: HashSet::new(),
                marks: 0,
                read_budget: Duration::from_millis(1500),
                stop: Default::default(),
                last_input: std::sync::Arc::new(std::sync::Mutex::new(Instant::now())),
            }
        }
        /// The user took over and came back: every id is dropped and the screen is read again (spec 9.5).
        pub fn invalidate(&mut self) {
            self.map.invalidate_all();
            self.reads.clear();
        }
        pub fn last_read(&self, w: WindowId) -> Option<&Read> {
            self.reads.get(&w).map(|r| &r.1)
        }
    }

    fn fail(text: impl Into<String>) -> ToolResult {
        ToolResult { ok: false, text: text.into(), ..Default::default() }
    }
    fn ok(text: impl Into<String>) -> ToolResult {
        ToolResult { ok: true, text: text.into(), ..Default::default() }
    }
    fn needs(n: Need, text: impl Into<String>) -> ToolResult {
        ToolResult { ok: false, text: text.into(), needs: Some(n), ..Default::default() }
    }
    fn ms(t: Instant) -> u32 {
        t.elapsed().as_millis() as u32
    }

    fn arg_str<'a>(a: &'a Value, k: &str) -> Option<&'a str> {
        a.get(k).and_then(|v| v.as_str())
    }
    fn arg_u64(a: &Value, k: &str) -> Option<u64> {
        a.get(k).and_then(|v| v.as_u64().or_else(|| v.as_f64().map(|f| f as u64)).or_else(|| v.as_str().and_then(|s| s.trim().trim_matches(['[', ']']).parse().ok())))
    }
    fn arg_bool(a: &Value, k: &str) -> bool {
        a.get(k).and_then(|v| v.as_bool()).unwrap_or(false)
    }

    struct Target {
        window: WindowInfo,
        app: AppInfo,
    }

    fn platform_err(app: &str, e: PlatformError) -> String {
        match e {
            PlatformError::Timeout => format!("{app} did not answer in time (it may be busy). Wait or read the window again."),
            PlatformError::Invalid => "That is no longer on screen. Read the window again.".into(),
            PlatformError::Denied(m) | PlatformError::Other(m) => m,
        }
    }

    fn target(p: &dyn Platform, s: &Session, args: &Value) -> Result<Target, String> {
        let wid = arg_u64(args, "window").map(|w| WindowId(w as u32)).unwrap_or(s.ctx.target_window);
        let window = p.windows().map_err(|e| e.to_string())?.into_iter().find(|w| w.id == wid).ok_or("The window DeskAuto was working in is gone. Use mac_apps and mac_open to pick one.")?;
        let app = p.apps().map_err(|e| e.to_string())?.into_iter().find(|a| a.proc.pid == window.proc.pid).ok_or("That window's app is gone.")?;
        Ok(Target { window, app })
    }

    fn manual_ax(p: &dyn Platform, s: &mut Session, app: &AppInfo) {
        const NEEDS: [&str; 7] = ["com.google.Chrome", "com.microsoft.edgemac", "com.brave.Browser", "com.tinyspeck.slackmacgap", "com.microsoft.VSCode", "com.hnc.Discord", "com.electron."];
        if NEEDS.iter().any(|b| app.bundle.starts_with(b)) && s.manual_ax.insert(app.proc.pid) {
            let _ = p.set_manual_accessibility(&app.proc);
            std::thread::sleep(Duration::from_millis(300)); // the tree builds on first use
        }
    }

    /// Read the target window; with `full == false`, only what changed since the last read.
    fn read(p: &dyn Platform, s: &mut Session, t: &Target, full: bool) -> Result<Read, String> {
        manual_ax(p, s, &t.app);
        let (tree, cut) = p.tree(t.window.id, s.read_budget).map_err(|e| platform_err(&t.app.name, e))?;
        let prev = s.reads.get(&t.window.id).map(|r| r.1.clone());
        let r = render(&mut s.map, &tree, &t.window.proc, t.window.id, prev.as_ref(), full || prev.is_none(), cut, BUDGET_LINES);
        s.reads.insert(t.window.id, (tree, r.clone()));
        Ok(r)
    }

    fn header(t: &Target) -> String {
        format!("{} — window {} \"{}\"", t.app.name, t.window.id.0, t.window.title)
    }

    /// The element now, or a refusal that carries the reason and the window read fresh.
    fn element(p: &dyn Platform, s: &mut Session, t: &Target, id: ElementId) -> Result<RawNode, ToolResult> {
        match recheck(p, &s.map, id) {
            Recheck::Ok(n) => Ok(n),
            Recheck::Refused { reason } => {
                let fresh = read(p, s, t, true).map(|r| format!("\n\nThe window now:\n{}", r.text)).unwrap_or_default();
                Err(fail(format!("Not done: {reason}.{fresh}")))
            }
        }
    }

    fn id_arg(args: &Value, k: &str) -> Result<ElementId, ToolResult> {
        arg_u64(args, k).map(ElementId).ok_or_else(|| fail(format!("Give `{k}`: the element's id from mac_read (the number in [ ]).")))
    }

    fn label(n: &RawNode) -> String {
        let name = if n.name.trim().is_empty() { n.help.clone().unwrap_or_default() } else { n.name.clone() };
        format!("{} \"{}\"", n.role.trim_start_matches("AX").to_lowercase(), name.trim())
    }

    fn desc(t: &Target, kind: ActKind, n: Option<&RawNode>) -> ActionDesc {
        ActionDesc {
            app: t.app.bundle.clone(),
            kind,
            focused_role: n.map(|n| n.role.clone()),
            target_role: n.map(|n| n.role.clone()),
            target_name: n.map(|n| n.name.clone()),
            target_identifier: n.and_then(|n| n.identifier.clone()),
            target_help: n.and_then(|n| n.help.clone()),
            ..Default::default()
        }
    }

    /// Classify; irreversible actions need an approval bound to this element (and are used once).
    fn gate(p: &dyn Platform, s: &mut Session, t: &Target, d: &ActionDesc, element: Option<ElementId>, args: &Value) -> Result<(), ToolResult> {
        match classify(d) {
            Verdict::Allow => Ok(()),
            Verdict::Deny { reason } => Err(fail(format!("Refused: {reason}."))),
            Verdict::Irreversible { kind, summary } => {
                if d.kind == ActKind::Shell && d.text.as_deref().is_some_and(|c| s.shell_allow.iter().any(|a| c.trim_start().starts_with(a.as_str()))) {
                    return Ok(());
                }
                let bound = binding(p, t, args);
                if let Some(aid) = arg_u64(args, "_approval") {
                    let matches = s.approvals.get(aid).is_some_and(|r| r.element == element && r.kind == kind && r.bound == bound);
                    if matches && s.approvals.poll(aid, p.now()) == Some(Outcome::Approved) {
                        s.approvals.finish(aid);
                        return Ok(());
                    }
                }
                let mut ctx = s.ctx.clone();
                ctx.unattended |= crate::link::unattended(*s.last_input.lock().unwrap(), Instant::now(), "local");
                let via = Approvals::via_for(kind, &s.approval_settings, &ctx);
                let req = ApprovalReq { id: 0, element, summary, detail: format!("in {}", t.app.name), kind, via, bound };
                let id = s.approvals.request(req, p.now());
                let req = s.approvals.get(id).cloned().expect("just made");
                Err(needs(Need::Approval(req), "This can't be undone, so it needs your approval first."))
            }
        }
    }

    const DEFAULT_PROFILES: &str = include_str!("../profiles/defaults.json");

    /// What works in an app (spec 9.4): the shipped defaults, with what DeskAuto learned on this Mac on top.
    pub fn profile(store: Option<&Store>, bundle: &str) -> Value {
        let defaults: Value = serde_json::from_str(DEFAULT_PROFILES).unwrap_or_else(|_| json!({}));
        let mut v = defaults.get(bundle).cloned().unwrap_or_else(|| json!({}));
        if let Some(learned) = store.and_then(|s| s.profile(bundle).ok().flatten()) {
            if let (Some(base), Some(over)) = (v.as_object_mut(), learned.as_object()) {
                for (k, x) in over {
                    base.insert(k.clone(), x.clone());
                }
            }
        }
        v
    }

    /// What an approval is bound to besides the element: the exact action (its args) and the window as it was
    /// (title and on-top layers), so a late "yes" never applies to a changed screen.
    fn binding(p: &dyn Platform, t: &Target, args: &Value) -> String {
        let mut a = args.clone();
        if let Some(o) = a.as_object_mut() {
            o.remove("_approval");
            o.remove("_drive");
            o.remove("_confirmed");
        }
        let layers = p.tree(t.window.id, Duration::from_millis(800)).map(|(n, _)| {
            let mut v = vec![];
            n.walk(&mut |x, _| if x.layer != Layer::Window { v.push(format!("{:?}:{}", x.layer, x.name)) });
            v.join("|")
        }).unwrap_or_default();
        format!("{a}#{}#{layers}", t.window.title)
    }

    fn profile_needs_drive(store: &Store, bundle: &str) -> bool {
        profile(Some(store), bundle).get("needs_drive").and_then(|b| b.as_bool()).unwrap_or(false)
    }

    fn remember_drive(store: &Store, bundle: &str) {
        let mut v = store.profile(bundle).ok().flatten().unwrap_or_else(|| json!({}));
        v["needs_drive"] = json!(true);
        v["background_clicks"] = json!(false);
        let _ = store.set_profile(bundle, &v);
    }

    fn driving(store: &Store, s: &Session, t: &Target, args: &Value) -> bool {
        s.ctx.mode == Mode::Drive || arg_bool(args, "_drive") || profile_needs_drive(store, &t.app.bundle)
    }

    fn post(p: &dyn Platform, s: &Session, t: &Target, e: Posted, drive: bool) -> Result<(), String> {
        if let Posted::Mouse { at, .. } | Posted::Scroll { at, .. } = &e {
            point_in_target(p, &s.ctx, *at)?;
        }
        p.post(e, (!drive).then_some(t.window.proc)).map_err(|e| platform_err(&t.app.name, e))
    }

    /// The element's on-screen point, scrolling it into view first when it is off screen.
    fn point_of(p: &dyn Platform, t: &Target, n: &RawNode) -> Result<((f64, f64), Rect), String> {
        let f = n.frame.ok_or("That element has no position on screen.")?;
        let w = t.window.frame;
        let inside = f.x + f.w > w.x && f.y + f.h > w.y && f.x < w.x + w.w && f.y < w.y + w.h;
        if inside {
            return Ok((f.center(), f));
        }
        p.perform(&n.handle, AxAction::ScrollToVisible).map_err(|e| platform_err(&t.app.name, e))?;
        let now = p.refresh(&n.handle).ok().flatten().and_then(|x| x.frame).ok_or("It scrolled out of reach.")?;
        Ok((now.center(), now))
    }

    fn before(p: &dyn Platform, t: &Target) -> Result<RawNode, String> {
        p.tree(t.window.id, Duration::from_millis(1500)).map(|x| x.0).map_err(|e| platform_err(&t.app.name, e))
    }

    /// After an action: settle, note repeats, read what changed, and say it in words.
    fn finish(p: &dyn Platform, s: &mut Session, t: &Target, said: String, st: Settle, key: &str, act: Instant, pointer: Option<(f64, f64)>) -> ToolResult {
        let look = Instant::now();
        let repeat = s.repeat.note(key, st.changed);
        let mut text = format!("{said} → {}", st.change.clone().unwrap_or_default());
        if st.changed {
            if let Ok(r) = read(p, s, t, false) {
                text += &format!("\n{}", r.text);
            }
        }
        match repeat {
            RepeatSignal::Ok => {}
            RepeatSignal::Warn => text += "\nThat changed nothing twice: try another way (a menu item, the keyboard, or read the window again).",
            RepeatSignal::Stuck => {
                return ToolResult { ok: false, text: format!("{text}\nStuck: the same action changed nothing three times."), change: st.change, ..Default::default() };
            }
        }
        ToolResult { ok: true, text, change: st.change.clone(), pointer, timing: Timing { act_ms: ms(act), settle_ms: st.ms, look_ms: ms(look) }, ..Default::default() }
    }

    fn overlay_at(s: &Session, at: (f64, f64), rect: Option<Rect>) {
        if let Some(r) = rect {
            (s.overlay)(OverlayEvent::Ring { rect: r });
        }
        (s.overlay)(OverlayEvent::Pointer { to: at, click: true });
    }

    fn b64(data: &[u8]) -> String {
        const T: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
        let mut out = String::with_capacity(data.len().div_ceil(3) * 4);
        for c in data.chunks(3) {
            let n = (c[0] as u32) << 16 | (*c.get(1).unwrap_or(&0) as u32) << 8 | *c.get(2).unwrap_or(&0) as u32;
            out.push(T[(n >> 18) as usize & 63] as char);
            out.push(T[(n >> 12) as usize & 63] as char);
            out.push(if c.len() > 1 { T[(n >> 6) as usize & 63] as char } else { '=' });
            out.push(if c.len() > 2 { T[n as usize & 63] as char } else { '=' });
        }
        out
    }

    pub fn dispatch(p: &dyn Platform, store: &Store, s: &mut Session, call: &ToolCall, limit: Duration) -> ToolResult {
        if let Err(e) = guard(p, &s.ctx, call, &s.blocked) {
            return fail(e);
        }
        let t0 = Instant::now();
        let mut r = match run(p, store, s, call) {
            Ok(r) | Err(r) => r,
        };
        if t0.elapsed() > limit && r.ok {
            r.text += &format!("\n(This took {} s.)", t0.elapsed().as_secs());
        }
        let _ = store.log(&format!("{} {} → {}", call.name, call.args, if r.ok { "ok" } else if r.needs.is_some() { "waiting" } else { "refused" }));
        r
    }

    fn run(p: &dyn Platform, store: &Store, s: &mut Session, call: &ToolCall) -> Result<ToolResult, ToolResult> {
        let a = &call.args;
        if call.name == "mac_apps" {
            return Ok(apps(p, s));
        }
        if call.name == "mac_clear" {
            (s.overlay)(OverlayEvent::Clear);
            return Ok(ok("Cleared the marks."));
        }
        if call.name == "mac_open" {
            return open(p, s, a);
        }
        if call.name == "mac_files" {
            return files(s, a);
        }
        if call.name == "mac_do" {
            return Ok(run_do(p, store, s, a));
        }
        let t = target(p, s, a).map_err(fail)?;
        if s.ctx.mode == Mode::ConfirmEach && ACTING.contains(&call.name.as_str()) && call.name != "mac_do" && !arg_bool(a, "_confirmed") {
            return Err(confirm_first(p, s, &call.name, a));
        }
        let act = Instant::now();
        match call.name.as_str() {
            "mac_read" => {
                let r = read(p, s, &t, arg_bool(a, "full")).map_err(fail)?;
                Ok(ToolResult { ok: true, text: format!("{}\n{}", header(&t), r.text), timing: Timing { look_ms: ms(act), ..Default::default() }, ..Default::default() })
            }
            "mac_find" => {
                let q = arg_str(a, "query").ok_or_else(|| fail("Give `query`."))?.to_lowercase();
                read(p, s, &t, true).map_err(fail)?;
                let words: Vec<&str> = q.split_whitespace().collect();
                let lines: Vec<String> = s.reads[&t.window.id].1.lines.iter().map(|l| l.1.clone()).filter(|l| words.iter().all(|w| l.to_lowercase().contains(w))).take(40).collect();
                Ok(ok(if lines.is_empty() { format!("Nothing matches \"{q}\" in {}.", header(&t)) } else { lines.join("\n") }))
            }
            "mac_text" => {
                let n = element(p, s, &t, id_arg(a, "id")?)?;
                let all: Vec<char> = n.value.unwrap_or_default().chars().collect();
                let from = arg_u64(a, "from").unwrap_or(0) as usize;
                let to = (arg_u64(a, "to").unwrap_or(from as u64 + 8000) as usize).min(all.len());
                Ok(ok(format!("{} characters in all; {}–{}:\n{}", all.len(), from, to, all.get(from.min(to)..to).map(|c| c.iter().collect::<String>()).unwrap_or_default())))
            }
            "mac_screenshot" => screenshot(p, s, &t, a),
            "mac_wait" => wait(p, s, &t, a),
            "mac_click" => click(p, store, s, &t, a, act),
            "mac_fill" | "mac_type" | "mac_paste" => typing(p, store, s, &t, a, &call.name, act),
            "mac_select" => select(p, s, &t, a, act),
            "mac_keys" => keys(p, store, s, &t, a, act),
            "mac_scroll" => scroll(p, store, s, &t, a, act),
            "mac_hover" => {
                let n = element(p, s, &t, id_arg(a, "id")?)?;
                if !driving(store, s, &t, a) {
                    return Err(needs(Need::Escalate { app: t.app.name.clone() }, "Hovering moves your pointer: it needs Drive."));
                }
                let (at, rect) = point_of(p, &t, &n).map_err(fail)?;
                overlay_at(s, at, Some(rect));
                p.post(Posted::MouseMove { to: at }, None).map_err(|e| fail(platform_err(&t.app.name, e)))?;
                let st = settle(p, t.window.id, &n, s.settle);
                Ok(finish(p, s, &t, format!("Hovered over {}", label(&n)), st, "hover", act, Some(at)))
            }
            "mac_drag" => drag(p, s, &t, a, act),
            "mac_menu" => menu(p, s, &t, a, act),
            "mac_window" => window(p, s, &t, a, act),
            "mac_dialog" => dialog(p, s, &t, a, act),
            "mac_click_at" => click_at(p, store, s, &t, a, act),
            "mac_script" | "mac_shell" => script(p, s, &t, a, &call.name),
            "mac_mark" | "mac_point" => mark(p, s, &t, a, &call.name),
            other => Err(fail(format!("There is no tool {other}."))),
        }
    }

    /// "Ask before each step": show what will happen (pointer and ring on the target) and wait for the OK.
    fn confirm_first(p: &dyn Platform, s: &mut Session, tool: &str, a: &Value) -> ToolResult {
        let target = arg_u64(a, "id").and_then(|i| match recheck(p, &s.map, ElementId(i)) {
            Recheck::Ok(n) => Some(n),
            Recheck::Refused { .. } => None,
        });
        if let Some(f) = target.as_ref().and_then(|n| n.frame) {
            overlay_at(s, f.center(), Some(f));
        }
        let on = target.as_ref().map(|n| format!(" {}", label(n))).unwrap_or_default();
        let what = match tool {
            "mac_click" => format!("Click{on}"),
            "mac_type" | "mac_fill" | "mac_paste" => format!("Type \"{}\" into{on}", arg_str(a, "text").unwrap_or("").chars().take(60).collect::<String>()),
            "mac_keys" => format!("Press {}", arg_str(a, "keys").unwrap_or("")),
            "mac_menu" => format!("Choose {}", arg_str(a, "path").unwrap_or("")),
            "mac_open" => format!("Open {}", arg_str(a, "app").or(arg_str(a, "file")).or(arg_str(a, "url")).unwrap_or("")),
            other => format!("{}{on}", other.trim_start_matches("mac_")),
        };
        needs(Need::Confirm { what: what.clone() }, format!("Waiting for your OK: {what}."))
    }

    fn apps(p: &dyn Platform, s: &Session) -> ToolResult {
        let ws = p.windows().unwrap_or_default();
        let mut out = vec![];
        for a in p.apps().unwrap_or_default() {
            out.push(format!("{}{} ({})", a.name, if a.front { " (front)" } else { "" }, a.bundle));
            for w in ws.iter().filter(|w| w.proc.pid == a.proc.pid) {
                out.push(format!("    window {} \"{}\"{}", w.id.0, w.title, if w.id == s.ctx.target_window { "  ← working here" } else { "" }));
            }
        }
        ok(out.join("\n"))
    }

    fn open(p: &dyn Platform, s: &mut Session, a: &Value) -> Result<ToolResult, ToolResult> {
        let what = if let Some(x) = arg_str(a, "app") {
            OpenWhat::App(x.into())
        } else if let Some(x) = arg_str(a, "url") {
            OpenWhat::Url(x.into())
        } else if let Some(x) = arg_str(a, "file") {
            OpenWhat::File(x.into())
        } else {
            return Err(fail("Give `app`, `file` or `url`."));
        };
        p.open(&what).map_err(|e| fail(e.to_string()))?;
        let until = Instant::now() + Duration::from_secs(5);
        loop {
            let apps = p.apps().unwrap_or_default();
            let front = apps.iter().find(|x| x.front).cloned();
            let wanted = match &what {
                OpenWhat::App(n) => front.as_ref().filter(|f| f.name.eq_ignore_ascii_case(n) || f.bundle.eq_ignore_ascii_case(n)),
                _ => front.as_ref(),
            };
            if let Some(f) = wanted {
                if let Some(w) = p.windows().unwrap_or_default().into_iter().find(|w| w.proc.pid == f.proc.pid) {
                    s.ctx.target_window = w.id;
                    return Ok(ok(format!("{} is in front; working in its window {} \"{}\". Read it next.", f.name, w.id.0, w.title)));
                }
            }
            if Instant::now() >= until {
                return Err(fail("Opened, but the app did not come forward with a window within 5 s. Use mac_apps to look."));
            }
            std::thread::sleep(Duration::from_millis(150));
        }
    }

    fn files(s: &Session, a: &Value) -> Result<ToolResult, ToolResult> {
        let roots: Vec<PathBuf> = s.files_roots.iter().filter_map(|r| r.canonicalize().ok()).collect();
        let inside = |p: &std::path::Path| -> Result<PathBuf, ToolResult> {
            let c = p.canonicalize().or_else(|_| p.parent().and_then(|d| d.canonicalize().ok()).map(|d| d.join(p.file_name().unwrap_or_default())).ok_or(())).map_err(|_| fail("No such file or folder."))?;
            if roots.iter().any(|r| c.starts_with(r)) {
                Ok(c)
            } else {
                Err(fail("That is outside the folders you allowed (Settings › Approvals › Files)."))
            }
        };
        let path = inside(std::path::Path::new(arg_str(a, "path").ok_or_else(|| fail("Give `path`."))?))?;
        match arg_str(a, "op").unwrap_or("list") {
            "list" => {
                let mut names: Vec<String> = std::fs::read_dir(&path).map_err(|e| fail(e.to_string()))?.filter_map(|e| e.ok()).map(|e| format!("{}{}", e.file_name().to_string_lossy(), if e.path().is_dir() { "/" } else { "" })).collect();
                names.sort();
                Ok(ok(names.join("\n")))
            }
            "read" => {
                let b = std::fs::read(&path).map_err(|e| fail(e.to_string()))?;
                Ok(ok(String::from_utf8_lossy(&b[..b.len().min(64_000)]).to_string()))
            }
            op @ ("move" | "copy") => {
                let to = inside(std::path::Path::new(arg_str(a, "to").ok_or_else(|| fail("Give `to`."))?))?;
                let to = if to.is_dir() { to.join(path.file_name().unwrap_or_default()) } else { to };
                if to.exists() {
                    return Err(fail("Something with that name is already there; DeskAuto does not overwrite files."));
                }
                if op == "move" { std::fs::rename(&path, &to) } else { std::fs::copy(&path, &to).map(|_| ()) }.map_err(|e| fail(e.to_string()))?;
                Ok(ok(format!("{} {} → {}", if op == "move" { "Moved" } else { "Copied" }, path.display(), to.display())))
            }
            other => Err(fail(format!("Unknown op {other}: list, read, move or copy."))),
        }
    }

    fn screenshot(p: &dyn Platform, s: &mut Session, t: &Target, a: &Value) -> Result<ToolResult, ToolResult> {
        let mut mask = vec![];
        if let Some((tree, _)) = s.reads.get(&t.window.id) {
            tree.walk(&mut |n, _| {
                if let (true, Some(f)) = (n.secure, n.frame) {
                    mask.push(Rect { x: f.x - t.window.frame.x, y: f.y - t.window.frame.y, w: f.w, h: f.h });
                }
            });
        }
        let target = match a.get("closeup") {
            Some(c) => ShotTarget::Region(t.window.id, serde_json::from_value(c.clone()).map_err(|_| fail("closeup is {x, y, w, h} in the window's points"))?),
            None => ShotTarget::Window(t.window.id),
        };
        let shot = p.screenshot(target, (1280, 800), &mask).map_err(|e| fail(platform_err(&t.app.name, e)))?;
        let id = format!("s{}", s.shots.len() + 1);
        s.shots.insert(id.clone(), ShotMeta { window: t.window.id, frame: shot.window_frame, w: shot.w, h: shot.h, hash: shot.hash });
        Ok(ToolResult {
            ok: true,
            text: format!("Screenshot {id} of {} ({}×{} px; points = px × {:.2}).", header(t), shot.w, shot.h, t.window.frame.w / shot.w.max(1) as f64),
            screenshot: Some(ShotRef { id, media_type: "image/png".into(), data_b64: b64(&shot.png), w: shot.w, h: shot.h }),
            ..Default::default()
        })
    }

    fn wait(p: &dyn Platform, s: &mut Session, t: &Target, a: &Value) -> Result<ToolResult, ToolResult> {
        let q = arg_str(a, "query").ok_or_else(|| fail("Give `query`."))?.to_lowercase();
        let gone = arg_bool(a, "gone");
        let secs = arg_u64(a, "timeout_s").unwrap_or(10).clamp(1, 30);
        let until = Instant::now() + Duration::from_secs(secs);
        loop {
            let found = match arg_str(a, "for").unwrap_or("element") {
                "window" => p.windows().unwrap_or_default().iter().any(|w| w.title.to_lowercase().contains(&q)),
                _ => read(p, s, t, true).map(|r| r.lines.iter().any(|l| l.1.to_lowercase().contains(&q))).unwrap_or(false),
            };
            if found != gone {
                return Ok(ok(format!("\"{q}\" {}.", if gone { "is gone" } else { "is there" })));
            }
            if s.stop.load(std::sync::atomic::Ordering::SeqCst) {
                return Err(fail("Stopped."));
            }
            if Instant::now() >= until {
                return Err(fail(format!("Waited {secs} s: \"{q}\" {}.", if gone { "is still there" } else { "did not appear" })));
            }
            std::thread::sleep(Duration::from_millis(250));
        }
    }

    fn click(p: &dyn Platform, store: &Store, s: &mut Session, t: &Target, a: &Value, act: Instant) -> Result<ToolResult, ToolResult> {
        let id = id_arg(a, "id")?;
        let n = element(p, s, t, id)?;
        gate(p, s, t, &desc(t, ActKind::Click, Some(&n)), Some(id), a)?;
        let button = if arg_str(a, "button") == Some("right") { 1 } else { 0 };
        let clicks = arg_u64(a, "clicks").unwrap_or(1).clamp(1, 3) as u8;
        let drive = driving(store, s, t, a);
        let (at, rect) = point_of(p, t, &n).map_err(fail)?;
        let pre = before(p, t).map_err(fail)?;
        overlay_at(s, at, Some(rect));
        let mut by_ax = false;
        if clicks == 1 {
            let action = if button == 1 { AxAction::ShowMenu } else { AxAction::Press };
            match p.perform(&n.handle, action) {
                Ok(()) => by_ax = true,
                Err(PlatformError::Timeout) => return Err(fail(platform_err(&t.app.name, PlatformError::Timeout))),
                Err(_) => {}
            }
        }
        if !by_ax {
            post(p, s, t, Posted::Mouse { at, button, clicks, window: Some(t.window.id) }, drive).map_err(fail)?;
        }
        let mut st = settle(p, t.window.id, &pre, s.settle);
        if !st.changed && !drive && s.ctx.mode == Mode::Background {
            // a slow app may still be reacting: look once more before asking to take over (and clicking again)
            st = settle(p, t.window.id, &pre, SettleOpts { quiet_samples: 6, ..s.settle });
        }
        if !st.changed && !drive && s.ctx.mode == Mode::Background {
            return Err(needs(Need::Escalate { app: t.app.name.clone() }, format!("Clicking {} in the background changed nothing.", label(&n))));
        }
        if !st.changed && drive && by_ax {
            post(p, s, t, Posted::Mouse { at, button, clicks, window: Some(t.window.id) }, true).map_err(fail)?;
            st = settle(p, t.window.id, &pre, s.settle);
        }
        if arg_bool(a, "_drive") {
            remember_drive(store, &t.app.bundle);
        }
        Ok(finish(p, s, t, format!("Clicked {id} {}", label(&n)), st, &format!("click {}", id.0), act, Some(at)))
    }

    fn typing(p: &dyn Platform, store: &Store, s: &mut Session, t: &Target, a: &Value, tool: &str, act: Instant) -> Result<ToolResult, ToolResult> {
        let text = arg_str(a, "text").ok_or_else(|| fail("Give `text`."))?;
        let id = match arg_u64(a, "id") {
            Some(i) => ElementId(i),
            None => {
                read(p, s, t, true).map_err(fail)?;
                let tree = &s.reads[&t.window.id].0;
                let mut focused = None;
                tree.walk(&mut |n, _| {
                    if n.focused && focused.is_none() {
                        focused = Some(n.handle);
                    }
                });
                let h = focused.ok_or_else(|| fail("Nothing has keyboard focus: give `id`."))?;
                s.map.id_of(h).ok_or_else(|| fail("Read the window first."))?
            }
        };
        let n = element(p, s, t, id)?;
        if n.secure {
            return Err(needs(Need::User { message: format!("Type the password into {} yourself; DeskAuto never types passwords.", label(&n)) }, "A password field: only you type into it."));
        }
        let kind = if tool == "mac_paste" { ActKind::Paste } else { ActKind::Type };
        let mut d = desc(t, kind, Some(&n));
        d.text = Some(text.into());
        gate(p, s, t, &d, Some(id), a)?;
        let drive = driving(store, s, t, a);
        let plans = match tool {
            "mac_fill" => vec![TypePlan::SetValue],
            "mac_paste" => vec![TypePlan::Paste],
            _ => plan_typing(&n, text),
        };
        let pre = before(p, t).map_err(fail)?;
        let at = n.frame.map(|f| f.center());
        if let Some(at) = at {
            overlay_at(s, at, n.frame);
        }
        let mut used = None;
        let mut last_err = String::new();
        for plan in plans {
            let r = match &plan {
                TypePlan::SetValue => p.set_value(&n.handle, text).map_err(|e| platform_err(&t.app.name, e)),
                TypePlan::InsertSelected => p.set_selected_text(&n.handle, text).map_err(|e| platform_err(&t.app.name, e)),
                TypePlan::Paste => {
                    let g = ClipGuard::new(p);
                    g.put(&ClipGuard::text(text));
                    let (code, flags) = s.layout.shortcut("cmd+v").expect("known key");
                    let r = post(p, s, t, Posted::Key { code, flags, window: Some(t.window.id) }, drive);
                    // the clipboard goes back only once the paste landed (or after 1.5 s), so a slow app never pastes the person's own clipboard
                    let until = Instant::now() + if s.settle.interval.is_zero() { Duration::ZERO } else { Duration::from_millis(1500) };
                    while Instant::now() < until && !p.refresh(&n.handle).ok().flatten().and_then(|x| x.value).is_some_and(|v| v.contains(text)) {
                        std::thread::sleep(Duration::from_millis(100));
                    }
                    r
                }
                TypePlan::Keystrokes { chunks } => chunks.iter().try_for_each(|c| post(p, s, t, Posted::Unicode { text: c.clone() }, drive)),
            };
            if let Err(e) = r {
                last_err = e;
                continue;
            }
            let after = p.refresh(&n.handle).ok().flatten().unwrap_or_else(|| n.clone());
            match verify_typed(&n, &after, text, false) {
                Ok(()) => {
                    used = Some(plan);
                    break;
                }
                Err(e) => last_err = e,
            }
        }
        let Some(how) = used else {
            return Err(fail(format!("Could not type into {}: {last_err}", label(&n))));
        };
        let st = settle(p, t.window.id, &pre, s.settle);
        let how = match how {
            TypePlan::SetValue => "set",
            TypePlan::InsertSelected => "inserted",
            TypePlan::Paste => "pasted",
            TypePlan::Keystrokes { .. } => "typed",
        };
        let shown: String = text.chars().take(60).collect();
        Ok(finish(p, s, t, format!("{} \"{shown}\" into {id} {} ({how}, verified)", if tool == "mac_fill" { "Filled" } else { "Typed" }, label(&n)), st, &format!("type {}", id.0), act, at))
    }

    fn select(p: &dyn Platform, s: &mut Session, t: &Target, a: &Value, act: Instant) -> Result<ToolResult, ToolResult> {
        let id = id_arg(a, "id")?;
        let value = arg_str(a, "value").ok_or_else(|| fail("Give `value`: the item's name."))?;
        let n = element(p, s, t, id)?;
        let mut d = desc(t, ActKind::Select, Some(&n));
        d.target_name = Some(value.to_string());
        gate(p, s, t, &d, Some(id), a)?;
        let pre = before(p, t).map_err(fail)?;
        if n.role == "AXComboBox" {
            p.set_value(&n.handle, value).map_err(|e| fail(platform_err(&t.app.name, e)))?;
        } else {
            p.perform(&n.handle, AxAction::Press).map_err(|e| fail(platform_err(&t.app.name, e)))?;
            std::thread::sleep(Duration::from_millis(150));
            let (tree, _) = p.tree(t.window.id, s.read_budget).map_err(|e| fail(platform_err(&t.app.name, e)))?;
            let mut item = None;
            tree.walk(&mut |x, _| {
                if item.is_none() && x.role == "AXMenuItem" && x.name.trim().eq_ignore_ascii_case(value.trim()) {
                    item = Some(x.handle);
                }
            });
            let Some(h) = item else {
                let _ = p.perform(&n.handle, AxAction::Cancel);
                return Err(fail(format!("No item \"{value}\" in {}.", label(&n))));
            };
            p.perform(&h, AxAction::Press).map_err(|e| fail(platform_err(&t.app.name, e)))?;
        }
        let after = p.refresh(&n.handle).ok().flatten();
        let now = after.as_ref().and_then(|x| x.value.clone().or(Some(x.name.clone()))).unwrap_or_default();
        if !now.to_lowercase().contains(&value.to_lowercase()) {
            return Err(fail(format!("{} now shows \"{now}\", not \"{value}\".", label(&n))));
        }
        let st = settle(p, t.window.id, &pre, s.settle);
        Ok(finish(p, s, t, format!("Chose \"{value}\" in {id} {}", label(&n)), st, &format!("select {}", id.0), act, n.frame.map(|f| f.center())))
    }

    fn keys(p: &dyn Platform, store: &Store, s: &mut Session, t: &Target, a: &Value, act: Instant) -> Result<ToolResult, ToolResult> {
        let k = arg_str(a, "keys").ok_or_else(|| fail("Give `keys`, e.g. \"cmd+t\" or \"return\"."))?;
        let tree = before(p, t).map_err(fail)?;
        let mut focused = None;
        tree.walk(&mut |n, _| {
            if n.focused && focused.is_none() {
                focused = Some(n.clone());
            }
        });
        let mut d = desc(t, ActKind::Keys, focused.as_ref());
        d.keys = Some(k.into());
        gate(p, s, t, &d, None, a)?;
        let (code, flags) = s.layout.shortcut(k).map_err(fail)?;
        let drive = driving(store, s, t, a) || crate::guard::is_system_shortcut(k);
        post(p, s, t, Posted::Key { code, flags, window: Some(t.window.id) }, drive).map_err(fail)?;
        let st = settle(p, t.window.id, &tree, s.settle);
        Ok(finish(p, s, t, format!("Pressed {k}"), st, &format!("keys {k}"), act, None))
    }

    fn scroll(p: &dyn Platform, store: &Store, s: &mut Session, t: &Target, a: &Value, act: Instant) -> Result<ToolResult, ToolResult> {
        let pre = before(p, t).map_err(fail)?;
        if let Some(to) = arg_u64(a, "to") {
            let n = element(p, s, t, ElementId(to))?;
            p.perform(&n.handle, AxAction::ScrollToVisible).map_err(|e| fail(platform_err(&t.app.name, e)))?;
            let st = settle(p, t.window.id, &pre, s.settle);
            return Ok(finish(p, s, t, format!("Scrolled {} into view", label(&n)), st, &format!("scroll to {to}"), act, None));
        }
        let at = match arg_u64(a, "id") {
            Some(i) => element(p, s, t, ElementId(i))?.frame.map(|f| f.center()),
            None => None,
        }
        .unwrap_or_else(|| t.window.frame.center());
        let n = arg_u64(a, "amount").unwrap_or(5).clamp(1, 30) as i32;
        let dir = arg_str(a, "direction").unwrap_or("down");
        let (dy, dx) = match dir {
            "up" => (n, 0),
            "left" => (0, n),
            "right" => (0, -n),
            _ => (-n, 0),
        };
        post(p, s, t, Posted::Scroll { at, dy, dx }, driving(store, s, t, a)).map_err(fail)?;
        let st = settle(p, t.window.id, &pre, s.settle);
        Ok(finish(p, s, t, format!("Scrolled {dir} {n}"), st, &format!("scroll {dir}"), act, Some(at)))
    }

    fn drag(p: &dyn Platform, s: &mut Session, t: &Target, a: &Value, act: Instant) -> Result<ToolResult, ToolResult> {
        let from = element(p, s, t, id_arg(a, "from")?)?;
        let to = element(p, s, t, id_arg(a, "to")?)?;
        let mut d = desc(t, ActKind::Drag, Some(&to));
        d.target_name = Some(to.name.clone());
        gate(p, s, t, &d, arg_u64(a, "to").map(ElementId), a)?;
        let (f, _) = point_of(p, t, &from).map_err(fail)?;
        let (g, rect) = point_of(p, t, &to).map_err(fail)?;
        let pre = before(p, t).map_err(fail)?;
        overlay_at(s, g, Some(rect));
        p.post(Posted::Drag { from: f, to: g }, None).map_err(|e| fail(platform_err(&t.app.name, e)))?;
        let st = settle(p, t.window.id, &pre, s.settle);
        Ok(finish(p, s, t, format!("Dragged {} onto {}", label(&from), label(&to)), st, "drag", act, Some(g)))
    }

    fn menu_items(bar: &RawNode) -> Vec<(Vec<String>, crate::platform::Handle)> {
        let mut out = vec![];
        bar.walk(&mut |n, up| {
            if n.role == "AXMenuItem" && !n.name.trim().is_empty() {
                let mut path: Vec<String> = up.iter().filter(|x| x.role == "AXMenuBarItem" || x.role == "AXMenuItem").map(|x| x.name.trim().to_string()).collect();
                path.push(n.name.trim().to_string());
                out.push((path, n.handle));
            }
        });
        out
    }

    fn menu(p: &dyn Platform, s: &mut Session, t: &Target, a: &Value, act: Instant) -> Result<ToolResult, ToolResult> {
        let bar = p.menu_bar(&t.app.proc, Duration::from_secs(2)).map_err(|e| fail(platform_err(&t.app.name, e)))?;
        let items = menu_items(&bar);
        if let Some(q) = arg_str(a, "search") {
            let q = q.to_lowercase();
            let hits: Vec<String> = items.iter().filter(|(path, _)| path.last().is_some_and(|l| l.to_lowercase().contains(&q))).map(|(path, _)| path.join(" › ")).take(30).collect();
            return Ok(ok(if hits.is_empty() { format!("No menu item matches \"{q}\".") } else { hits.join("\n") }));
        }
        let Some(want) = arg_str(a, "path") else {
            let tops: Vec<String> = bar.children.iter().map(|c| c.name.clone()).filter(|n| !n.is_empty()).collect();
            return Ok(ok(format!("Menus: {}. Give `path` like \"File › Export as PDF…\", or `search`.", tops.join(", "))));
        };
        let norm = |x: &str| x.trim().trim_end_matches('…').trim_end_matches("...").trim().to_lowercase();
        let want: Vec<String> = want.split(['›', '>']).map(norm).collect();
        let (path, h) = items
            .iter()
            .find(|(path, _)| path.len() == want.len() && path.iter().zip(&want).all(|(x, w)| norm(x) == *w))
            .cloned()
            .ok_or_else(|| fail(format!("No menu item {}. Use `search` to find it.", want.join(" › "))))?;
        let node = bar.find(h).cloned();
        if node.as_ref().is_some_and(|n| !n.enabled) {
            return Err(fail(format!("{} is greyed out right now.", path.join(" › "))));
        }
        let mut d = desc(t, ActKind::Menu, node.as_ref());
        d.menu_path = Some(path.clone());
        gate(p, s, t, &d, None, a)?;
        let pre = before(p, t).map_err(fail)?;
        p.perform(&h, AxAction::Press).map_err(|e| fail(platform_err(&t.app.name, e)))?;
        let st = settle(p, t.window.id, &pre, s.settle);
        Ok(finish(p, s, t, format!("Chose {}", path.join(" › ")), st, &format!("menu {}", path.join(">")), act, None))
    }

    fn window(p: &dyn Platform, s: &mut Session, t: &Target, a: &Value, act: Instant) -> Result<ToolResult, ToolResult> {
        let op = arg_str(a, "op").unwrap_or("focus");
        let (tree, _) = p.tree(t.window.id, s.read_budget).map_err(|e| fail(platform_err(&t.app.name, e)))?;
        let pre = tree.clone();
        let button = |sub: &str| {
            let mut h = None;
            tree.walk(&mut |n, _| {
                if h.is_none() && n.subrole.as_deref() == Some(sub) {
                    h = Some(n.handle);
                }
            });
            h
        };
        let h = match op {
            "focus" => {
                p.perform(&tree.handle, AxAction::Raise).map_err(|e| fail(platform_err(&t.app.name, e)))?;
                None
            }
            "close" => button("AXCloseButton"),
            "minimize" => button("AXMinimizeButton"),
            "zoom" | "fullscreen" => button("AXFullScreenButton").or_else(|| button("AXZoomButton")),
            other => return Err(fail(format!("mac_window can focus, close, minimize or zoom; not {other} yet."))),
        };
        if let Some(h) = h {
            p.perform(&h, AxAction::Press).map_err(|e| fail(platform_err(&t.app.name, e)))?;
        } else if op != "focus" {
            return Err(fail(format!("This window has no {op} button.")));
        }
        let st = settle(p, t.window.id, &pre, s.settle);
        Ok(finish(p, s, t, format!("Window {}: {op}", t.window.id.0), st, &format!("window {op}"), act, None))
    }

    fn dialog(p: &dyn Platform, s: &mut Session, t: &Target, a: &Value, act: Instant) -> Result<ToolResult, ToolResult> {
        let (tree, _) = p.tree(t.window.id, s.read_budget).map_err(|e| fail(platform_err(&t.app.name, e)))?;
        let mut panel = None;
        tree.walk(&mut |n, _| {
            if panel.is_none() && matches!(n.layer, Layer::Sheet | Layer::Dialog) {
                panel = Some(n.clone());
            }
        });
        let panel = panel.ok_or_else(|| fail("No open or save panel is showing."))?;
        if let Some(dir) = arg_str(a, "path") {
            let go = s.layout.shortcut("cmd+shift+g").expect("known key");
            p.post(Posted::Key { code: go.0, flags: go.1, window: Some(t.window.id) }, Some(t.window.proc)).map_err(|e| fail(platform_err(&t.app.name, e)))?;
            std::thread::sleep(Duration::from_millis(300));
            p.post(Posted::Unicode { text: dir.into() }, Some(t.window.proc)).map_err(|e| fail(platform_err(&t.app.name, e)))?;
            let ret = s.layout.shortcut("return").expect("known key");
            p.post(Posted::Key { code: ret.0, flags: ret.1, window: Some(t.window.id) }, Some(t.window.proc)).map_err(|e| fail(platform_err(&t.app.name, e)))?;
            std::thread::sleep(Duration::from_millis(300));
        }
        if let Some(name) = arg_str(a, "name") {
            let mut field = None;
            panel.walk(&mut |n, _| {
                if field.is_none() && n.role == "AXTextField" && !n.secure {
                    field = Some(n.handle);
                }
            });
            p.set_value(&field.ok_or_else(|| fail("No name field in this panel."))?, name).map_err(|e| fail(platform_err(&t.app.name, e)))?;
        }
        if arg_bool(a, "confirm") {
            let mut b = None;
            panel.walk(&mut |n, _| {
                if b.is_none() && n.role == "AXButton" && n.enabled && ["save", "open", "choose", "export", "ok", "sichern", "enregistrer", "guardar", "salva"].contains(&n.name.trim().to_lowercase().as_str()) {
                    b = Some(n.handle);
                }
            });
            p.perform(&b.ok_or_else(|| fail("No Save or Open button is enabled."))?, AxAction::Press).map_err(|e| fail(platform_err(&t.app.name, e)))?;
        }
        let st = settle(p, t.window.id, &tree, s.settle);
        if let (Some(dir), Some(name), true) = (arg_str(a, "path"), arg_str(a, "name"), arg_bool(a, "confirm")) {
            let file = std::path::Path::new(&dir.replace('~', &std::env::var("HOME").unwrap_or_default())).join(name);
            let until = Instant::now() + Duration::from_secs(3);
            while !file.exists() && Instant::now() < until {
                std::thread::sleep(Duration::from_millis(150));
            }
            if !file.exists() {
                return Err(fail(format!("The panel closed, but {} is not there.", file.display())));
            }
        }
        Ok(finish(p, s, t, "Used the panel".into(), st, "dialog", act, None))
    }

    fn click_at(p: &dyn Platform, store: &Store, s: &mut Session, t: &Target, a: &Value, act: Instant) -> Result<ToolResult, ToolResult> {
        let id = arg_str(a, "screenshot").ok_or_else(|| fail("Give `screenshot`: the id from mac_screenshot."))?;
        let meta = s.shots.get(id).ok_or_else(|| fail("Unknown screenshot id: take a new screenshot."))?;
        if meta.window != t.window.id || meta.frame != Some(t.window.frame) {
            return Err(fail("The window moved since that screenshot: take a new one."));
        }
        let now = p.screenshot(ShotTarget::Window(t.window.id), (1280, 800), &[]).map_err(|e| fail(platform_err(&t.app.name, e)))?;
        if now.hash != meta.hash {
            return Err(fail("The window changed since that screenshot: take a new one."));
        }
        let (x, y) = (a.get("x").and_then(|v| v.as_f64()).unwrap_or(-1.0), a.get("y").and_then(|v| v.as_f64()).unwrap_or(-1.0));
        if x < 0.0 || y < 0.0 || x > meta.w as f64 || y > meta.h as f64 {
            return Err(fail(format!("Give `x` and `y` inside the screenshot (0–{}, 0–{}).", meta.w, meta.h)));
        }
        let f = t.window.frame;
        let at = (f.x + x * f.w / meta.w as f64, f.y + y * f.h / meta.h as f64);
        let hit = p.element_at(at).ok().flatten().map(|x| x.2);
        gate(p, s, t, &desc(t, ActKind::Click, hit.as_ref()), None, a)?;
        let pre = before(p, t).map_err(fail)?;
        overlay_at(s, at, None);
        post(p, s, t, Posted::Mouse { at, button: 0, clicks: 1, window: Some(t.window.id) }, driving(store, s, t, a)).map_err(fail)?;
        let st = settle(p, t.window.id, &pre, s.settle);
        Ok(finish(p, s, t, format!("Clicked at ({x:.0}, {y:.0}) in {id}"), st, &format!("click_at {x} {y}"), act, Some(at)))
    }

    fn script(p: &dyn Platform, s: &mut Session, t: &Target, a: &Value, tool: &str) -> Result<ToolResult, ToolResult> {
        let (program, args, text) = if tool == "mac_shell" {
            let c = arg_str(a, "command").ok_or_else(|| fail("Give `command`."))?;
            ("/bin/zsh".to_string(), vec!["-lc".to_string(), c.to_string()], c.to_string())
        } else {
            let src = arg_str(a, "source").ok_or_else(|| fail("Give `source`."))?;
            match arg_str(a, "lang").unwrap_or("applescript") {
                "jxa" => ("/usr/bin/osascript".into(), vec!["-l".into(), "JavaScript".into(), "-e".into(), src.into()], src.to_string()),
                "shortcut" => ("/usr/bin/shortcuts".into(), vec!["run".into(), src.into()], format!("shortcuts run {src}")),
                _ => ("/usr/bin/osascript".into(), vec!["-e".into(), src.into()], src.to_string()),
            }
        };
        let mut d = desc(t, if tool == "mac_shell" { ActKind::Shell } else { ActKind::Script }, None);
        d.text = Some(text);
        gate(p, s, t, &d, None, a)?;
        let out = p.run(&program, &args, Duration::from_secs(60)).map_err(|e| fail(platform_err("The command", e)))?;
        let body = format!("{}{}", out.stdout, if out.stderr.trim().is_empty() { String::new() } else { format!("\n(stderr) {}", out.stderr) });
        let body: String = body.chars().take(8000).collect();
        let r = format!("exit {}\n{}", out.code, body.trim_end());
        Ok(if out.code == 0 { ok(r) } else { fail(r) })
    }

    fn mark(p: &dyn Platform, s: &mut Session, t: &Target, a: &Value, tool: &str) -> Result<ToolResult, ToolResult> {
        let rect_of = |s: &mut Session, v: &Value| -> Result<Rect, ToolResult> {
            if let Some(id) = v.as_u64().or_else(|| v.as_str().and_then(|x| x.trim_matches(['[', ']']).parse().ok())) {
                let n = element(p, s, t, ElementId(id))?;
                return n.frame.ok_or_else(|| fail("That element has no position on screen."));
            }
            let shot = v.get("screenshot").and_then(|x| x.as_str()).and_then(|id| s.shots.get(id)).ok_or_else(|| fail("A target is an element id, or {screenshot, x, y, w, h}."))?;
            let f = shot.frame.unwrap_or_default();
            let k = f.w / shot.w.max(1) as f64;
            let g = |n: &str| v.get(n).and_then(|x| x.as_f64()).unwrap_or(0.0);
            Ok(Rect { x: f.x + g("x") * k, y: f.y + g("y") * k, w: g("w").max(8.0) * k, h: g("h").max(8.0) * k })
        };
        let target = a.get("target").ok_or_else(|| fail("Give `target`."))?;
        let rect = rect_of(s, target)?;
        if tool == "mac_point" {
            (s.overlay)(OverlayEvent::Ring { rect });
            (s.overlay)(OverlayEvent::Pointer { to: rect.center(), click: false });
            return Ok(ToolResult { ok: true, text: "Pointing at it.".into(), pointer: Some(rect.center()), ..Default::default() });
        }
        let style = arg_str(a, "style").unwrap_or("circle").to_string();
        let mut rects = vec![rect];
        if let Some(steps) = a.get("steps").and_then(|x| x.as_array()) {
            for st in steps {
                rects.push(rect_of(s, st)?);
            }
        }
        s.marks += 1;
        let n = rects.len();
        (s.overlay)(OverlayEvent::Mark { id: format!("m{}", s.marks), style: style.clone(), rects, text: arg_str(a, "text").map(String::from), n: (n > 1).then_some(n as u32) });
        Ok(ToolResult { ok: true, text: format!("Marked ({style}, {n} target{}).", if n > 1 { "s" } else { "" }), pointer: Some(rect.center()), ..Default::default() })
    }

    /// Several steps in one call, stopping at the first failure, approval or escalation, or when another window,
    /// sheet or dialog comes up (the plan runner, spec 6.2).
    fn run_do(p: &dyn Platform, store: &Store, s: &mut Session, a: &Value) -> ToolResult {
        let steps = a.get("steps").and_then(|x| x.as_array()).cloned().unwrap_or_default();
        if steps.is_empty() || steps.len() > 20 {
            return fail("Give `steps`: 1 to 20 of {tool, args}.");
        }
        let mut lines = vec![];
        let mut done = 0;
        for (i, st) in steps.iter().enumerate() {
            if s.stop.load(std::sync::atomic::Ordering::SeqCst) {
                return ToolResult { ok: false, text: format!("{}\nStopped before step {}.", lines.join("\n"), i + 1).trim().to_string(), data: Some(json!({"done": done, "stopped_at": i})), ..Default::default() };
            }
            let tool = st.get("tool").and_then(|x| x.as_str()).unwrap_or("");
            if tool == "mac_do" || !tool.starts_with("mac_") {
                lines.push(format!("{}. not a step: {tool}", i + 1));
                break;
            }
            let window = s.ctx.target_window;
            let r = dispatch(p, store, s, &ToolCall { name: tool.into(), args: st.get("args").cloned().unwrap_or(json!({})) }, Duration::from_secs(10));
            let first = r.text.lines().next().unwrap_or("").to_string();
            lines.push(format!("{}. {first}", i + 1));
            if !r.ok || r.needs.is_some() {
                let mut out = r;
                out.text = format!("{}\nStopped at step {}.{}", lines.join("\n"), i + 1, out.text.split_once('\n').map(|x| format!("\n{}", x.1)).unwrap_or_default());
                out.data = Some(json!({"done": done, "stopped_at": i}));
                return out;
            }
            done += 1;
            let opened = r.change.as_deref().is_some_and(|c| c.contains("opened") || c.contains("window is now"));
            if (opened || s.ctx.target_window != window) && i + 1 < steps.len() {
                return ToolResult { ok: true, text: format!("{}\nStopped after step {} because {}: read before going on.\n{}", lines.join("\n"), i + 1, r.change.unwrap_or_default(), r.text.split_once('\n').map(|x| x.1).unwrap_or("")), change: None, data: Some(json!({"done": done, "stopped_at": i + 1})), ..Default::default() };
            }
        }
        ToolResult { ok: true, text: lines.join("\n"), data: Some(json!({"done": done})), ..Default::default() }
    }

    /// The step cache: find the element a step's wording meant last time, in the window as it is now (spec 7.1).
    pub fn cache_find(p: &dyn Platform, store: &Store, s: &mut Session, wording: &str) -> Result<Option<ElementId>, String> {
        let t = target(p, s, &Value::Null)?;
        if !s.reads.contains_key(&t.window.id) {
            read(p, s, &t, true)?;
        }
        let (tree, _) = s.reads[&t.window.id].clone();
        let key = CacheKey { bundle: t.app.bundle.clone(), version: t.app.version.clone(), window_kind: window_kind(&tree.role, &t.window.title), wording: wording.to_lowercase() };
        let Some(hit) = store.cache_lookup(&key, &fingerprint(&tree), now_ms())? else { return Ok(None) };
        let mut found = None;
        tree.walk(&mut |n, up| {
            if found.is_some() {
                return;
            }
            let hit = match &hit.find {
                FindBy::Identifier(i) => n.identifier.as_deref() == Some(i.as_str()),
                FindBy::RoleName { role, name, ancestors } => {
                    let names: Vec<String> = up.iter().filter(|x| !x.name.trim().is_empty()).map(|x| x.name.clone()).collect();
                    &n.role == role && &n.name == name && ancestors.iter().all(|a| names.contains(a))
                }
                FindBy::Menu(_) => false,
            };
            if hit {
                found = Some(n.handle);
            }
        });
        let Some(h) = found else { return Ok(None) };
        let Some(id) = s.map.id_of(h) else { return Ok(None) };
        Ok(matches!(recheck(p, &s.map, id), Recheck::Ok(_)).then_some(id))
    }

    /// Record how a step's wording was resolved, after the step succeeded. Never values or typed text.
    pub fn cache_learn(p: &dyn Platform, store: &Store, s: &mut Session, wording: &str, id: ElementId) -> Result<(), String> {
        let t = target(p, s, &Value::Null)?;
        let (tree, _) = s.reads.get(&t.window.id).cloned().ok_or("Read the window first.")?;
        let Recheck::Ok(n) = recheck(p, &s.map, id) else { return Err("That element changed.".into()) };
        let mut ancestors = vec![];
        tree.walk(&mut |x, up| {
            if x.handle == n.handle {
                ancestors = up.iter().filter(|a| !a.name.trim().is_empty() && a.role != "AXWindow").map(|a| a.name.clone()).collect();
            }
        });
        let find = match n.identifier.clone().filter(|i| !i.is_empty()) {
            Some(i) => FindBy::Identifier(i),
            None => FindBy::RoleName { role: n.role.clone(), name: n.name.clone(), ancestors },
        };
        let key = CacheKey { bundle: t.app.bundle, version: t.app.version, window_kind: window_kind(&tree.role, &t.window.title), wording: wording.to_lowercase() };
        store.cache_record(&CacheEntry { key, find, fingerprint: fingerprint(&tree), last_used: now_ms(), hits: 0 })
    }

    fn spec(description: &str, props: Value, required: &[&str]) -> Value {
        json!({"description": description, "inputSchema": {"type": "object", "properties": props, "required": required}})
    }

    /// Every tool's description and input schema, for the loop.
    pub fn tool_specs() -> Value {
        let id = json!({"type": "integer", "description": "The element's id from mac_read (the number in [ ])."});
        let win = json!({"type": "integer", "description": "A window id from mac_apps; default: the window DeskAuto is working in."});
        let target = json!({"description": "An element id, or {screenshot, x, y, w, h} in a screenshot's pixels."});
        json!({
            "mac_apps": spec("The running apps and their windows (with ids), and which window DeskAuto is working in.", json!({}), &[]),
            "mac_read": spec("Read a window as a list of elements `[id] role \"name\" = value (states)`, open menus, sheets and dialogs first. After the first read only changed and new lines come (new ids marked *); `full` for everything.", json!({"window": win, "full": {"type": "boolean"}}), &[]),
            "mac_find": spec("Find element lines matching words, searching the whole window (past the read's size limit).", json!({"query": {"type": "string"}, "window": win}), &["query"]),
            "mac_text": spec("The full text of a document or text area, in character ranges.", json!({"id": id, "from": {"type": "integer"}, "to": {"type": "integer"}}), &["id"]),
            "mac_screenshot": spec("A picture of the window (password fields blacked out), at most 1280×800; `closeup` {x, y, w, h} in the window's points for detail. Use when the element list does not show what you need.", json!({"window": win, "closeup": {"type": "object"}}), &[]),
            "mac_wait": spec("Wait (up to 30 s) for an element, text or window to appear, or with `gone` to disappear.", json!({"for": {"type": "string", "enum": ["element", "text", "window"]}, "query": {"type": "string"}, "gone": {"type": "boolean"}, "timeout_s": {"type": "integer"}}), &["query"]),
            "mac_click": spec("Click an element by id (the app's own press first). `button` right for a context menu, `clicks` 2 or 3. Says what changed.", json!({"id": id, "button": {"type": "string", "enum": ["left", "right"]}, "clicks": {"type": "integer"}}), &["id"]),
            "mac_fill": spec("Set a single-line field's value (replacing it), verified.", json!({"id": id, "text": {"type": "string"}}), &["id", "text"]),
            "mac_type": spec("Type text at the caret of a field or document (default: the focused one), verified. Never into password fields.", json!({"id": id, "text": {"type": "string"}}), &["text"]),
            "mac_paste": spec("Paste long text, several lines or a table into a field; the clipboard is restored afterwards.", json!({"id": id, "text": {"type": "string"}}), &["text"]),
            "mac_select": spec("Choose an item in a pop-up button or combo box by its name, verified.", json!({"id": id, "value": {"type": "string"}}), &["id", "value"]),
            "mac_keys": spec("Press a key or shortcut, e.g. \"cmd+t\", \"return\", \"cmd+shift+g\". Whole-Mac shortcuts need Drive.", json!({"keys": {"type": "string"}}), &["keys"]),
            "mac_scroll": spec("Scroll a list or the window (`direction`, `amount` 1–30), or scroll element `to` into view.", json!({"id": id, "direction": {"type": "string", "enum": ["up", "down", "left", "right"]}, "amount": {"type": "integer"}, "to": {"type": "integer"}}), &[]),
            "mac_hover": spec("Move the pointer over an element to show a tooltip or hover menu (needs Drive).", json!({"id": id}), &["id"]),
            "mac_drag": spec("Drag one element onto another (needs Drive).", json!({"from": id, "to": id}), &["from", "to"]),
            "mac_menu": spec("The app's menu bar: press an item by `path` (\"File › Export as PDF…\") without opening menus, `search` items by words, or list the menus. The most reliable way to act on a Mac.", json!({"path": {"type": "string"}, "search": {"type": "string"}}), &[]),
            "mac_window": spec("Focus, close, minimize or zoom a window by id.", json!({"window": win, "op": {"type": "string", "enum": ["focus", "close", "minimize", "zoom"]}}), &["op"]),
            "mac_open": spec("Open or switch to an app, open a file or a URL; DeskAuto then works in its window.", json!({"app": {"type": "string"}, "file": {"type": "string"}, "url": {"type": "string"}}), &[]),
            "mac_dialog": spec("Use an open or save panel: go to a folder `path`, set the file `name`, `confirm`; checks the file exists.", json!({"path": {"type": "string"}, "name": {"type": "string"}, "confirm": {"type": "boolean"}}), &[]),
            "mac_click_at": spec("Click a point of a screenshot (for canvas apps without elements); refused if the window moved or changed since.", json!({"screenshot": {"type": "string"}, "x": {"type": "number"}, "y": {"type": "number"}}), &["screenshot", "x", "y"]),
            "mac_do": spec("Run several steps in one call: [{tool, args}]. Stops at the first failure, an approval, or when a sheet, dialog or another window opens, and reports each step.", json!({"steps": {"type": "array", "items": {"type": "object", "properties": {"tool": {"type": "string"}, "args": {"type": "object"}}, "required": ["tool"]}}}), &["steps"]),
            "mac_script": spec("Run AppleScript, JXA or a Shortcut for scriptable apps (Finder, Mail, Calendar, Reminders, Notes, Safari, Music): one exact call instead of many clicks. Asks first.", json!({"lang": {"type": "string", "enum": ["applescript", "jxa", "shortcut"]}, "source": {"type": "string"}}), &["source"]),
            "mac_shell": spec("Run a shell command (zsh). Shown and approved first unless you allowed its pattern.", json!({"command": {"type": "string"}}), &["command"]),
            "mac_files": spec("List, read, move or copy files inside the folders the user allowed.", json!({"op": {"type": "string", "enum": ["list", "read", "move", "copy"]}, "path": {"type": "string"}, "to": {"type": "string"}}), &["op", "path"]),
            "mac_mark": spec("Draw on the screen to show the user something: circle, highlight, arrow, underline, box, label, steps (numbered badges on several targets) or spotlight. Never clicks.", json!({"target": target, "style": {"type": "string", "enum": ["circle", "highlight", "arrow", "underline", "box", "label", "steps", "spotlight"]}, "text": {"type": "string"}, "steps": {"type": "array"}}), &["target"]),
            "mac_point": spec("Move the DeskAuto pointer to an element and ring it, without clicking.", json!({"target": target}), &["target"]),
            "mac_clear": spec("Remove the marks from the screen.", json!({}), &[]),
        })
    }
}
