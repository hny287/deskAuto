use deskauto_core::approvals::{Outcome, Source};
use deskauto_core::fakes::{FakeApp, FakePlatform, Logged};
use deskauto_core::guard::{Mode, RunCtx};
use deskauto_core::platform::*;
use deskauto_core::settle::SettleOpts;
use deskauto_core::store::Store;
use deskauto_core::tools::{cache_find, cache_learn, dispatch, tool_specs, Need, OverlayEvent, Session, ToolCall, ToolResult};
use serde_json::{json, Value};
use std::sync::{Arc, Mutex};
use std::time::Duration;

const W: WindowId = WindowId(7);
const P: ProcId = ProcId { pid: 42, started: 1 };

/// Notes with an Export button that opens a Save sheet, a Send button, a text area and a slow button that does nothing.
fn notes() -> FakePlatform {
    let base = || {
        vec![
            RawNode::new(Handle(2), "AXButton", "Export").frame(10.0, 10.0, 60.0, 20.0),
            RawNode::new(Handle(3), "AXButton", "Send").frame(80.0, 10.0, 60.0, 20.0),
            RawNode::new(Handle(4), "AXTextArea", "Body").editable().value("").frame(10.0, 40.0, 400.0, 200.0),
            RawNode::new(Handle(5), "AXButton", "Nothing").frame(150.0, 10.0, 60.0, 20.0),
        ]
    };
    let t0 = RawNode::new(Handle(1), "AXWindow", "Q4 planning").frame(0.0, 0.0, 800.0, 600.0).with_children(base());
    let mut kids = base();
    kids.push(RawNode::new(Handle(6), "AXSheet", "Save").layer(Layer::Sheet).with_children(vec![RawNode::new(Handle(7), "AXButton", "Save")]));
    let t1 = RawNode::new(Handle(1), "AXWindow", "Q4 planning").frame(0.0, 0.0, 800.0, 600.0).with_children(kids);
    let menu = RawNode::new(Handle(100), "AXMenuBar", "").with_children(vec![RawNode::new(Handle(101), "AXMenuBarItem", "File").with_children(vec![RawNode::new(Handle(102), "AXMenu", "File").with_children(vec![
        RawNode::new(Handle(103), "AXMenuItem", "Export as PDF…"),
    ])])]);
    FakePlatform::new(vec![FakeApp::new(P, "com.apple.Notes", "Notes", W, vec![t0, t1]).on_press(Handle(2), 1).on_press(Handle(3), 1).on_press(Handle(103), 1).with_menu(menu)])
}

struct T {
    p: FakePlatform,
    store: Store,
    s: Session,
    overlay: Arc<Mutex<Vec<OverlayEvent>>>,
    _dir: std::path::PathBuf,
}

fn setup(mode: Mode) -> T {
    let dir = std::env::temp_dir().join(format!("deskauto-tools-{}-{:?}", std::process::id(), std::thread::current().id()));
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).unwrap();
    let store = Store::open(&dir).unwrap();
    let overlay = Arc::new(Mutex::new(vec![]));
    let o = overlay.clone();
    let mut s = Session::new(RunCtx { mode, target_window: W, ..Default::default() }, Box::new(move |e| o.lock().unwrap().push(e)));
    s.settle = SettleOpts { interval: Duration::ZERO, max: Duration::from_secs(1), quiet_samples: 2 };
    T { p: notes(), store, s, overlay, _dir: dir }
}

impl T {
    fn call(&mut self, name: &str, args: Value) -> ToolResult {
        dispatch(&self.p, &self.store, &mut self.s, &ToolCall { name: name.into(), args }, Duration::from_secs(10))
    }
    fn id(&mut self, needle: &str) -> u64 {
        let r = self.call("mac_read", json!({"full": true}));
        let line = r.text.lines().find(|l| l.contains(needle)).unwrap_or_else(|| panic!("{needle} not in\n{}", r.text));
        line.trim_start_matches('*').trim_start_matches('[').split(']').next().unwrap().parse().unwrap()
    }
}

#[test]
fn read_then_click_by_id() {
    let mut t = setup(Mode::Background);
    let id = t.id("\"Export\"");
    let r = t.call("mac_click", json!({"id": id}));
    assert!(r.ok, "{}", r.text);
    assert_eq!(r.change.as_deref(), Some("sheet \"Save\" opened"));
    assert!(t.p.log().contains(&Logged::Perform(Handle(2), AxAction::Press)), "the app's own action first");
    assert!(r.text.contains("sheet \"Save\" opened"));
}

#[test]
fn click_refused_on_stale_id_with_fresh_lines() {
    let mut t = setup(Mode::Background);
    let id = t.id("\"Export\"");
    t.p.invalidate(Handle(2));
    let r = t.call("mac_click", json!({"id": id}));
    assert!(!r.ok);
    assert!(r.text.contains("no longer on screen"), "{}", r.text);
    assert!(r.text.contains("## Window"), "fresh lines come with the refusal: {}", r.text);
    assert!(!t.p.log().iter().any(|l| matches!(l, Logged::Perform(..) | Logged::Post(..))), "nothing was clicked");
}

#[test]
fn send_button_needs_approval() {
    let mut t = setup(Mode::Background);
    let id = t.id("\"Send\"");
    let r = t.call("mac_click", json!({"id": id}));
    let Some(Need::Approval(req)) = &r.needs else { panic!("{r:?}") };
    assert!(!t.p.log().iter().any(|l| matches!(l, Logged::Perform(..))), "not pressed before approval");
    // the countdown runs out: approved
    t.s.approvals.answer(req.id, true, Source::Countdown).unwrap();
    assert_eq!(t.s.approvals.poll(req.id, std::time::Instant::now()), Some(Outcome::Approved));
    let r = t.call("mac_click", json!({"id": id, "_approval": req.id}));
    assert!(r.ok, "{}", r.text);
    assert!(t.p.log().contains(&Logged::Perform(Handle(3), AxAction::Press)));
    // an approval is used once
    let again = t.call("mac_click", json!({"id": id, "_approval": req.id}));
    assert!(matches!(again.needs, Some(Need::Approval(_))));
}

#[test]
fn approval_for_another_element_refused() {
    let mut t = setup(Mode::Background);
    let send = t.id("\"Send\"");
    let r = t.call("mac_click", json!({"id": send}));
    let Some(Need::Approval(req)) = r.needs else { panic!() };
    t.s.approvals.answer(req.id, true, Source::Chat).unwrap();
    let export = t.id("\"Export\"");
    let r = t.call("mac_click", json!({"id": export, "_approval": req.id}));
    assert!(r.ok, "export needs no approval and works: {}", r.text);
    let r = t.call("mac_menu", json!({"path": "File › Export as PDF…", "_approval": req.id}));
    assert!(r.needs.is_none(), "{}", r.text);
}

#[test]
fn background_no_change_asks_escalation() {
    let mut t = setup(Mode::Background);
    let id = t.id("\"Nothing\"");
    let r = t.call("mac_click", json!({"id": id}));
    assert!(matches!(r.needs, Some(Need::Escalate { ref app }) if app == "Notes"), "{r:?}");
    let r = t.call("mac_click", json!({"id": id, "_drive": true}));
    assert!(r.needs.is_none());
    assert!(t.p.log().iter().any(|l| matches!(l, Logged::Post(Posted::Mouse { .. }, None))), "posted through the HID tap in Drive");
    assert_eq!(t.store.profile("com.apple.Notes").unwrap().unwrap()["needs_drive"], true, "remembered for next time");
}

#[test]
fn profile_drive_skips_escalation() {
    let mut t = setup(Mode::Background);
    t.store.set_profile("com.apple.Notes", &json!({"needs_drive": true})).unwrap();
    let id = t.id("\"Nothing\"");
    let r = t.call("mac_click", json!({"id": id}));
    assert!(r.needs.is_none(), "{r:?}");
}

#[test]
fn do_stops_at_window_change() {
    let mut t = setup(Mode::Background);
    let export = t.id("\"Export\"");
    let nothing = t.id("\"Nothing\"");
    let r = t.call("mac_do", json!({"steps": [{"tool": "mac_click", "args": {"id": export}}, {"tool": "mac_click", "args": {"id": nothing}}]}));
    assert!(r.text.contains("1."), "{}", r.text);
    assert!(r.text.contains("Stopped after step 1"), "{}", r.text);
    assert_eq!(r.data.as_ref().unwrap()["done"], 1);
}

#[test]
fn click_at_refused_when_window_moved() {
    let mut t = setup(Mode::Drive);
    let shot = t.call("mac_screenshot", json!({}));
    let id = shot.screenshot.as_ref().unwrap().id.clone();
    t.p.move_window(W, Rect { x: 50.0, y: 0.0, w: 800.0, h: 600.0 });
    let r = t.call("mac_click_at", json!({"screenshot": id, "x": 20, "y": 20}));
    assert!(!r.ok);
    assert!(r.text.contains("moved"), "{}", r.text);
}

#[test]
fn guide_mode_mark_ok_click_refused() {
    let mut t = setup(Mode::Guide);
    let id = t.id("\"Export\"");
    let r = t.call("mac_click", json!({"id": id}));
    assert!(!r.ok && r.text.contains("Show me"), "{}", r.text);
    let r = t.call("mac_mark", json!({"target": id, "style": "circle", "text": "Start here"}));
    assert!(r.ok, "{}", r.text);
    assert!(matches!(&t.overlay.lock().unwrap()[0], OverlayEvent::Mark { style, .. } if style == "circle"));
}

#[test]
fn tool_times_out() {
    let mut t = setup(Mode::Background);
    let id = t.id("\"Export\"");
    t.p.hang(true);
    let r = t.call("mac_click", json!({"id": id}));
    assert!(!r.ok);
    assert!(r.text.contains("did not answer"), "{}", r.text);
}

#[test]
fn shell_needs_approval_unless_pattern() {
    let mut t = setup(Mode::Background);
    t.p.set_run_output(RunOutput { code: 0, stdout: "a.txt\n".into(), stderr: String::new() });
    let r = t.call("mac_shell", json!({"command": "ls ~/Desktop"}));
    assert!(matches!(r.needs, Some(Need::Approval(_))));
    t.s.shell_allow.push("ls ".into());
    let r = t.call("mac_shell", json!({"command": "ls ~/Desktop"}));
    assert!(r.ok && r.text.contains("a.txt"), "{}", r.text);
    let r = t.call("mac_shell", json!({"command": "rm -rf /"}));
    assert!(!r.ok && r.needs.is_none(), "never offered for approval: {}", r.text);
}

#[test]
fn files_outside_roots_refused() {
    let mut t = setup(Mode::Background);
    let root = t._dir.join("work");
    std::fs::create_dir_all(&root).unwrap();
    std::fs::write(root.join("a.txt"), "hello").unwrap();
    t.s.files_roots.push(root.clone());
    let r = t.call("mac_files", json!({"op": "read", "path": root.join("a.txt")}));
    assert!(r.ok && r.text.contains("hello"), "{}", r.text);
    let r = t.call("mac_files", json!({"op": "read", "path": "/etc/hosts"}));
    assert!(!r.ok && r.text.contains("outside"), "{}", r.text);
    let r = t.call("mac_files", json!({"op": "read", "path": root.join("../../etc/hosts")}));
    assert!(!r.ok, "no escaping with ..");
}

#[test]
fn every_result_has_timing() {
    let mut t = setup(Mode::Background);
    let id = t.id("\"Export\"");
    let r = t.call("mac_click", json!({"id": id}));
    let j = serde_json::to_value(&r).unwrap();
    for k in ["act_ms", "settle_ms", "look_ms"] {
        assert!(j["timing"][k].is_u64(), "{k} in {j}");
    }
    assert!(r.pointer.is_some(), "where it acted, for the overlay and replay");
}

#[test]
fn menu_by_path_without_opening() {
    let mut t = setup(Mode::Background);
    let r = t.call("mac_menu", json!({"path": "File › Export as PDF…"}));
    assert!(r.ok, "{}", r.text);
    assert!(t.p.log().contains(&Logged::Perform(Handle(103), AxAction::Press)));
    let r = t.call("mac_menu", json!({"search": "pdf"}));
    assert!(r.text.contains("File › Export as PDF…"), "{}", r.text);
}

#[test]
fn type_inserts_into_text_area_and_verifies() {
    let mut t = setup(Mode::Background);
    let id = t.id("\"Body\"");
    let r = t.call("mac_type", json!({"id": id, "text": "Hello team"}));
    assert!(r.ok, "{}", r.text);
    assert!(t.p.log().contains(&Logged::SetSelected(Handle(4), "Hello team".into())));
}

#[test]
fn open_switches_the_target() {
    let mut t = setup(Mode::Background);
    t.p.on_open(OpenWhat::App("Notes".into()), 0);
    let r = t.call("mac_open", json!({"app": "Notes"}));
    assert!(r.ok, "{}", r.text);
    assert!(t.p.log().contains(&Logged::Open(OpenWhat::App("Notes".into()))));
}

#[test]
fn cache_learns_and_finds_by_wording() {
    let mut t = setup(Mode::Background);
    let id = t.id("\"Export\"");
    cache_learn(&t.p, &t.store, &mut t.s, "the Export button", deskauto_core::elements::ElementId(id)).unwrap();
    let mut t2 = T { s: Session::new(RunCtx { target_window: W, ..Default::default() }, Box::new(|_| {})), ..t };
    t2.call("mac_read", json!({}));
    let found = cache_find(&t2.p, &t2.store, &mut t2.s, "the Export button").unwrap();
    assert!(found.is_some(), "found again by role and name in a new session");
}

#[test]
fn specs_cover_every_tool() {
    let specs = tool_specs();
    let names = [
        "mac_apps", "mac_read", "mac_find", "mac_text", "mac_screenshot", "mac_wait", "mac_click", "mac_fill", "mac_type", "mac_paste", "mac_select", "mac_keys", "mac_scroll", "mac_hover",
        "mac_drag", "mac_menu", "mac_window", "mac_open", "mac_dialog", "mac_click_at", "mac_do", "mac_script", "mac_shell", "mac_files", "mac_mark", "mac_point", "mac_clear",
    ];
    assert_eq!(names.len(), 27);
    for n in names {
        let s = &specs[n];
        assert!(s["description"].as_str().is_some_and(|d| d.len() > 20), "{n}");
        assert_eq!(s["inputSchema"]["type"], "object", "{n}");
    }
    assert_eq!(specs.as_object().unwrap().len(), 27);
}

#[test]
fn needs_serialize_without_clashing_keys() {
    let mut t = setup(Mode::Background);
    let id = t.id("\"Send\"");
    let r = t.call("mac_click", json!({"id": id}));
    let j = serde_json::to_value(&r).unwrap();
    assert_eq!(j["needs"]["need"], "approval");
    assert_eq!(j["needs"]["kind"], "send");
    let back: ToolResult = serde_json::from_value(j).expect("round trip");
    assert!(matches!(back.needs, Some(Need::Approval(_))));
}

#[test]
fn stop_flag_stops_a_plan_between_steps() {
    let mut t = setup(Mode::Background);
    let export = t.id("\"Export\"");
    t.s.stop.store(true, std::sync::atomic::Ordering::SeqCst);
    let r = t.call("mac_do", json!({"steps": [{"tool": "mac_click", "args": {"id": export}}]}));
    assert!(!r.ok && r.text.contains("Stopped"), "{}", r.text);
    assert!(!t.p.log().iter().any(|l| matches!(l, Logged::Perform(..))));
}

#[test]
fn window_arg_cannot_reach_a_blocked_app() {
    let mut t = setup(Mode::Background);
    t.s.blocked = deskauto_core::guard::BlockedApps::with(&["com.apple.Notes"]);
    t.s.ctx.target_window = WindowId(99); // working elsewhere; Notes (window 7) is blocked
    let r = t.call("mac_read", json!({"window": 7}));
    assert!(!r.ok && r.text.contains("blocked"), "{}", r.text);
}

#[test]
fn idle_local_task_gets_no_countdown() {
    let mut t = setup(Mode::Background);
    *t.s.last_input.lock().unwrap() = std::time::Instant::now() - Duration::from_secs(180);
    let id = t.id("\"Send\"");
    let r = t.call("mac_click", json!({"id": id}));
    let Some(Need::Approval(req)) = r.needs else { panic!("{r:?}") };
    assert!(!matches!(req.via, deskauto_core::approvals::Via::Countdown { .. }), "nobody at the Mac: {:?}", req.via);
}

#[test]
fn late_keys_approval_refused_after_the_window_changed() {
    let mut t = setup(Mode::Drive);
    t.call("mac_read", json!({"full": true}));
    let mut send = |t: &mut T, a: Option<u64>| t.call("mac_keys", match a { Some(i) => json!({"keys": "cmd+return", "_approval": i}), None => json!({"keys": "cmd+return"}) });
    let r = send(&mut t, None);
    let Some(Need::Approval(req)) = r.needs else { panic!("{r:?}") };
    t.s.approvals.answer(req.id, true, Source::Chat).unwrap();
    t.p.show(W, 1); // the window changed before the answer was used (a sheet opened)
    let r = send(&mut t, Some(req.id));
    assert!(matches!(r.needs, Some(Need::Approval(_))), "asked again, not sent: {r:?}");
}
