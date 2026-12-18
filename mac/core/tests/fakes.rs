use deskauto_core::fakes::{FakeApp, FakePlatform, Logged};
use deskauto_core::platform::*;
use std::time::Duration;

fn notes() -> FakePlatform {
    let proc = ProcId { pid: 42, started: 1 };
    let export = RawNode::new(Handle(2), "AXButton", "Export");
    let window = RawNode::new(Handle(1), "AXWindow", "Q4 planning").with_children(vec![export]);
    let dialog = RawNode::new(Handle(3), "AXSheet", "Export as PDF").layer(Layer::Sheet);
    let window2 = RawNode::new(Handle(1), "AXWindow", "Q4 planning").with_children(vec![dialog]);
    FakePlatform::new(vec![FakeApp::new(proc, "com.apple.Notes", "Notes", WindowId(7), vec![window, window2]).on_press(Handle(2), 1)])
}

#[test]
fn fake_press_advances_tree() {
    let p = notes();
    let (t, truncated) = p.tree(WindowId(7), Duration::from_secs(1)).unwrap();
    assert!(!truncated);
    assert_eq!(t.children[0].name, "Export");
    p.perform(&Handle(2), AxAction::Press).unwrap();
    let (t, _) = p.tree(WindowId(7), Duration::from_secs(1)).unwrap();
    assert_eq!(t.children[0].role, "AXSheet");
    assert_eq!(p.log(), vec![Logged::Perform(Handle(2), AxAction::Press)]);
}

#[test]
fn fake_hang_times_out_at_budget() {
    let p = notes();
    p.hang(true);
    let (t, truncated) = p.tree(WindowId(7), Duration::from_millis(50)).unwrap();
    assert!(truncated);
    assert!(t.children.is_empty());
}

#[test]
fn fake_refresh_none_after_invalidate() {
    let p = notes();
    p.invalidate(Handle(2));
    assert!(p.refresh(&Handle(2)).unwrap().is_none());
}
