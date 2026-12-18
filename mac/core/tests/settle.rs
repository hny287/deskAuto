use deskauto_core::fakes::{FakeApp, FakePlatform};
use deskauto_core::platform::*;
use deskauto_core::settle::{done_allowed, settle, RepeatGuard, RepeatSignal, SettleOpts};
use std::time::Duration;

const W: WindowId = WindowId(7);
fn win(kids: Vec<RawNode>) -> RawNode {
    RawNode::new(Handle(1), "AXWindow", "Doc").with_children(kids)
}
fn app() -> FakePlatform {
    let t0 = win(vec![RawNode::new(Handle(2), "AXButton", "Export")]);
    let t1 = win(vec![RawNode::new(Handle(2), "AXButton", "Export"), RawNode::new(Handle(3), "AXSheet", "Save").layer(Layer::Sheet)]);
    let t2 = win(vec![RawNode::new(Handle(2), "AXButton", "Export"), RawNode::new(Handle(3), "AXSheet", "Save").layer(Layer::Sheet).with_children(vec![RawNode::new(Handle(4), "AXButton", "Save")])]);
    FakePlatform::new(vec![FakeApp::new(ProcId { pid: 42, started: 1 }, "com.apple.Notes", "Notes", W, vec![t0, t1, t2])])
}
const FAST: SettleOpts = SettleOpts { interval: Duration::ZERO, max: Duration::from_secs(3), quiet_samples: 3 };

#[test]
fn settle_waits_for_two_equal_samples() {
    let p = app();
    let (before, _) = p.tree(W, Duration::from_secs(1)).unwrap();
    p.script_reads(W, vec![1, 2, 2]);
    let s = settle(&p, W, &before, FAST);
    assert!(s.changed && s.stable);
    assert_eq!(s.samples, 3);
    assert!(s.after.unwrap().find(Handle(4)).is_some(), "settled on the last state");
    assert_eq!(s.change.as_deref(), Some("sheet \"Save\" opened"));
}
#[test]
fn settle_reports_no_change() {
    let p = app();
    let (before, _) = p.tree(W, Duration::from_secs(1)).unwrap();
    let s = settle(&p, W, &before, FAST);
    assert!(!s.changed && s.stable);
    assert_eq!(s.change.as_deref(), Some("no change"));
}
#[test]
fn settle_counts_changed_items() {
    let a = win(vec![RawNode::new(Handle(2), "AXStaticText", "").value("1"), RawNode::new(Handle(3), "AXStaticText", "").value("2")]);
    let b = win(vec![RawNode::new(Handle(2), "AXStaticText", "").value("10"), RawNode::new(Handle(3), "AXStaticText", "").value("20")]);
    let p = FakePlatform::new(vec![FakeApp::new(ProcId { pid: 1, started: 1 }, "x", "X", W, vec![a.clone(), b])]);
    p.show(W, 1);
    let s = settle(&p, W, &a, FAST);
    assert_eq!(s.change.as_deref(), Some("2 items changed"));
}
#[test]
fn repeat_warns_then_stuck() {
    let mut g = RepeatGuard::default();
    assert_eq!(g.note("click [5]", false), RepeatSignal::Ok);
    assert_eq!(g.note("click [5]", false), RepeatSignal::Warn);
    assert_eq!(g.note("click [5]", false), RepeatSignal::Stuck);
    assert_eq!(g.note("click [6]", false), RepeatSignal::Ok, "per action");
}
#[test]
fn repeat_resets_on_change() {
    let mut g = RepeatGuard::default();
    g.note("scroll", false);
    g.note("scroll", true);
    assert_eq!(g.note("scroll", false), RepeatSignal::Ok);
}
#[test]
fn done_refused_after_no_change() {
    assert!(done_allowed(Some(false), None).is_err());
    assert!(done_allowed(Some(true), Some(false)).is_err());
    assert!(done_allowed(Some(true), Some(true)).is_ok());
    assert!(done_allowed(None, None).is_ok(), "nothing acted (a question answered)");
}
