use deskauto_core::fakes::{FakeApp, FakePlatform, Logged};
use deskauto_core::guard::{Mode, RunCtx};
use deskauto_core::platform::*;
use deskauto_core::settle::SettleOpts;
use deskauto_core::store::Store;
use deskauto_core::tools::{dispatch, profile, Need, Session, ToolCall, ToolResult};
use serde_json::json;
use std::time::Duration;

const W: WindowId = WindowId(7);

fn setup(bundle: &str, mode: Mode) -> (FakePlatform, Store, Session, std::path::PathBuf) {
    let t = RawNode::new(Handle(1), "AXWindow", "W").frame(0.0, 0.0, 800.0, 600.0).with_children(vec![RawNode::new(Handle(2), "AXButton", "Nothing").frame(10.0, 10.0, 60.0, 20.0)]);
    let p = FakePlatform::new(vec![FakeApp::new(ProcId { pid: 42, started: 1 }, bundle, "App", W, vec![t])]);
    let dir = std::env::temp_dir().join(format!("deskauto-modes-{}-{:?}", std::process::id(), std::thread::current().id()));
    let _ = std::fs::remove_dir_all(&dir);
    let store = Store::open(&dir).unwrap();
    let mut s = Session::new(RunCtx { mode, target_window: W, ..Default::default() }, Box::new(|_| {}));
    s.settle = SettleOpts { interval: Duration::ZERO, max: Duration::from_secs(1), quiet_samples: 2 };
    (p, store, s, dir)
}
fn go(p: &FakePlatform, st: &Store, s: &mut Session, name: &str, args: serde_json::Value) -> ToolResult {
    dispatch(p, st, s, &ToolCall { name: name.into(), args }, Duration::from_secs(5))
}
fn id(r: &ToolResult) -> u64 {
    r.text.lines().find(|l| l.contains("Nothing")).unwrap().trim_start_matches('[').split(']').next().unwrap().parse().unwrap()
}

#[test]
fn defaults_load() {
    assert_eq!(profile(None, "com.figma.Desktop")["tree_useful"], false);
    assert_eq!(profile(None, "com.tinyspeck.slackmacgap")["needs_drive"], true);
    assert_eq!(profile(None, "com.example.unknown"), json!({}));
}

#[test]
fn escalation_recorded_in_profile() {
    let (p, st, mut s, _d) = setup("com.example.app", Mode::Background);
    let r = go(&p, &st, &mut s, "mac_read", json!({"full": true}));
    let i = id(&r);
    assert!(matches!(go(&p, &st, &mut s, "mac_click", json!({"id": i})).needs, Some(Need::Escalate { .. })));
    go(&p, &st, &mut s, "mac_click", json!({"id": i, "_drive": true}));
    assert_eq!(profile(Some(&st), "com.example.app")["needs_drive"], true);
}

#[test]
fn next_run_starts_in_drive_for_needs_drive_app() {
    let (p, st, mut s, _d) = setup("com.tinyspeck.slackmacgap", Mode::Background);
    let r = go(&p, &st, &mut s, "mac_read", json!({"full": true}));
    let r = go(&p, &st, &mut s, "mac_click", json!({"id": id(&r)}));
    assert!(r.needs.is_none(), "Slack needs Drive by default: no question, {r:?}");
    assert!(p.log().iter().any(|l| matches!(l, Logged::Post(Posted::Mouse { .. }, None))));
}

#[test]
fn confirm_each_asks_before_every_act() {
    let (p, st, mut s, _d) = setup("com.apple.Notes", Mode::ConfirmEach);
    let r = go(&p, &st, &mut s, "mac_read", json!({"full": true}));
    let i = id(&r);
    let r = go(&p, &st, &mut s, "mac_click", json!({"id": i}));
    match r.needs {
        Some(Need::Confirm { what }) => assert!(what.contains("Nothing"), "{what}"),
        other => panic!("{other:?}"),
    }
    assert!(!p.log().iter().any(|l| matches!(l, Logged::Perform(..))), "nothing happens before the OK");
    go(&p, &st, &mut s, "mac_click", json!({"id": i, "_confirmed": true}));
    assert!(p.log().iter().any(|l| matches!(l, Logged::Perform(..))));
    assert!(go(&p, &st, &mut s, "mac_read", json!({})).needs.is_none(), "reads are never asked about");
}
