use deskauto_core::fakes::{FakeApp, FakePlatform};
use deskauto_core::guard::{guard, point_in_target, BlockedApps, Mode, RunCtx};
use deskauto_core::platform::*;
use deskauto_core::tools::ToolCall;
use serde_json::json;

const W: WindowId = WindowId(7);
const P: ProcId = ProcId { pid: 42, started: 1 };

fn mac(bundle: &str) -> FakePlatform {
    let win = RawNode::new(Handle(1), "AXWindow", "Doc").frame(0.0, 0.0, 800.0, 600.0).with_children(vec![RawNode::new(Handle(2), "AXButton", "OK").frame(10.0, 10.0, 40.0, 20.0)]);
    let other = RawNode::new(Handle(10), "AXWindow", "Other").frame(900.0, 0.0, 400.0, 400.0).with_children(vec![RawNode::new(Handle(11), "AXButton", "X").frame(910.0, 10.0, 40.0, 20.0)]);
    FakePlatform::new(vec![
        FakeApp::new(P, bundle, "App", W, vec![win]),
        FakeApp::new(ProcId { pid: 50, started: 1 }, "com.apple.Safari", "Safari", WindowId(8), vec![other]),
    ])
}
fn ctx(mode: Mode) -> RunCtx {
    RunCtx { mode, target_window: W, ..Default::default() }
}
fn call(name: &str, args: serde_json::Value) -> ToolCall {
    ToolCall { name: name.into(), args }
}

#[test]
fn guide_refuses_click() {
    let e = guard(&mac("com.apple.Notes"), &ctx(Mode::Guide), &call("mac_click", json!({"id": 1})), &BlockedApps::default()).unwrap_err();
    assert!(e.contains("Show me"), "{e}");
}
#[test]
fn guide_allows_mark_and_read() {
    let p = mac("com.apple.Notes");
    for t in ["mac_mark", "mac_point", "mac_clear", "mac_read", "mac_find", "mac_screenshot"] {
        assert!(guard(&p, &ctx(Mode::Guide), &call(t, json!({})), &BlockedApps::default()).is_ok(), "{t}");
    }
}
#[test]
fn own_pid_refused() {
    let p = mac("com.apple.Notes");
    p.set_own_pid(42);
    assert!(guard(&p, &ctx(Mode::Drive), &call("mac_read", json!({})), &BlockedApps::default()).is_err());
}
#[test]
fn blocked_app_refused_for_read() {
    let e = guard(&mac("com.1password.1password"), &ctx(Mode::Drive), &call("mac_read", json!({})), &BlockedApps::default()).unwrap_err();
    assert!(e.contains("blocked"), "{e}");
}
#[test]
fn users_own_blocked_list() {
    let b = BlockedApps::with(&["com.apple.Notes"]);
    assert!(guard(&mac("com.apple.Notes"), &ctx(Mode::Drive), &call("mac_read", json!({})), &b).is_err());
}
#[test]
fn click_point_outside_target_window_refused() {
    let p = mac("com.apple.Notes");
    assert!(point_in_target(&p, &ctx(Mode::Background), (20.0, 15.0)).is_ok());
    let e = point_in_target(&p, &ctx(Mode::Drive), (920.0, 15.0)).unwrap_err();
    assert!(e.contains("another window"), "{e}");
}
#[test]
fn cmd_tab_needs_drive() {
    let p = mac("com.apple.Notes");
    assert!(guard(&p, &ctx(Mode::Background), &call("mac_keys", json!({"keys": "cmd+tab"})), &BlockedApps::default()).is_err());
    assert!(guard(&p, &ctx(Mode::Drive), &call("mac_keys", json!({"keys": "cmd+tab"})), &BlockedApps::default()).is_ok());
    assert!(guard(&p, &ctx(Mode::Background), &call("mac_drag", json!({})), &BlockedApps::default()).is_err());
}
#[test]
fn shell_refused_for_mcp_unless_allowed() {
    let p = mac("com.apple.Notes");
    let mut c = ctx(Mode::Drive);
    c.mcp = true;
    assert!(guard(&p, &c, &call("mac_shell", json!({"command": "ls"})), &BlockedApps::default()).is_err());
    c.allow_scripts = true;
    assert!(guard(&p, &c, &call("mac_shell", json!({"command": "ls"})), &BlockedApps::default()).is_ok());
}
