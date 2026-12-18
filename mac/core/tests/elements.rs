use deskauto_core::elements::{recheck, ElementMap, Recheck};
use deskauto_core::fakes::{FakeApp, FakePlatform};
use deskauto_core::lines::render;
use deskauto_core::platform::*;
use std::time::Duration;

const P: ProcId = ProcId { pid: 42, started: 1 };
const W: WindowId = WindowId(7);

fn row(h: u64, cells: &[&str]) -> RawNode {
    RawNode::new(Handle(h), "AXRow", "").with_children(
        cells.iter().enumerate().map(|(i, c)| RawNode::new(Handle(h * 10 + i as u64), "AXCell", "").with_children(vec![RawNode::new(Handle(h * 100 + i as u64), "AXStaticText", "").value(c)])).collect(),
    )
}

fn app(trees: Vec<RawNode>) -> FakePlatform {
    FakePlatform::new(vec![FakeApp::new(P, "com.apple.finder", "Finder", W, trees)])
}

fn read(p: &FakePlatform, map: &mut ElementMap) -> deskauto_core::lines::Read {
    let (t, trunc) = p.tree(W, Duration::from_secs(1)).unwrap();
    render(map, &t, &P, W, None, true, trunc, 400)
}

fn id_of(r: &deskauto_core::lines::Read, needle: &str) -> deskauto_core::elements::ElementId {
    let line = r.text.lines().find(|l| l.contains(needle)).unwrap_or_else(|| panic!("no line with {needle} in\n{}", r.text));
    let n: u64 = line.trim_start_matches('*').trim_start_matches('[').split(']').next().unwrap().parse().unwrap();
    deskauto_core::elements::ElementId(n)
}

#[test]
fn ids_monotonic_never_reused() {
    let win = RawNode::new(Handle(1), "AXWindow", "W").with_children(vec![RawNode::new(Handle(2), "AXButton", "A"), RawNode::new(Handle(3), "AXButton", "B")]);
    let p = app(vec![win]);
    let mut m = ElementMap::default();
    let r = read(&p, &mut m);
    let b = id_of(&r, "\"B\"");
    m.invalidate_all();
    let r2 = read(&p, &mut m);
    assert!(id_of(&r2, "\"A\"").0 > b.0, "ids after invalidate_all must be new");
}

#[test]
fn same_element_keeps_its_id_across_reads() {
    let win = RawNode::new(Handle(1), "AXWindow", "W").with_children(vec![RawNode::new(Handle(2), "AXButton", "A")]);
    let p = app(vec![win]);
    let mut m = ElementMap::default();
    let a1 = id_of(&read(&p, &mut m), "\"A\"");
    let a2 = id_of(&read(&p, &mut m), "\"A\"");
    assert_eq!(a1, a2);
}

#[test]
fn recheck_ok_same_role_and_name() {
    let win = RawNode::new(Handle(1), "AXWindow", "W").with_children(vec![RawNode::new(Handle(2), "AXButton", "Export")]);
    let p = app(vec![win]);
    let mut m = ElementMap::default();
    let id = id_of(&read(&p, &mut m), "Export");
    assert!(matches!(recheck(&p, &m, id), Recheck::Ok(_)));
}

#[test]
fn recheck_refuses_when_name_changed() {
    let a = RawNode::new(Handle(1), "AXWindow", "W").with_children(vec![RawNode::new(Handle(2), "AXButton", "Export")]);
    let b = RawNode::new(Handle(1), "AXWindow", "W").with_children(vec![RawNode::new(Handle(2), "AXButton", "Cancel")]);
    let p = app(vec![a, b]);
    let mut m = ElementMap::default();
    let id = id_of(&read(&p, &mut m), "Export");
    p.show(W, 1);
    match recheck(&p, &m, id) {
        Recheck::Refused { reason } => assert!(reason.contains("now \"Cancel\""), "{reason}"),
        r => panic!("expected refusal, got {r:?}"),
    }
}

#[test]
fn recheck_refuses_when_row_text_changed() {
    let a = RawNode::new(Handle(1), "AXWindow", "W").with_children(vec![RawNode::new(Handle(5), "AXTable", "").with_children(vec![row(6, &["Q4 plan", "Today"]), row(7, &["Budget", "Monday"])])]);
    let b = RawNode::new(Handle(1), "AXWindow", "W").with_children(vec![RawNode::new(Handle(5), "AXTable", "").with_children(vec![row(6, &["Budget", "Monday"]), row(7, &["Q4 plan", "Today"])])]);
    let p = app(vec![a, b]);
    let mut m = ElementMap::default();
    let id = id_of(&read(&p, &mut m), "Q4 plan");
    p.show(W, 1); // re-sorted: the same handles now hold other rows
    assert!(matches!(recheck(&p, &m, id), Recheck::Refused { .. }));
}

#[test]
fn recheck_ignores_value_for_editable_text() {
    let a = RawNode::new(Handle(1), "AXWindow", "W").with_children(vec![RawNode::new(Handle(2), "AXTextField", "To").editable().value("")]);
    let b = RawNode::new(Handle(1), "AXWindow", "W").with_children(vec![RawNode::new(Handle(2), "AXTextField", "To").editable().value("team@")]);
    let p = app(vec![a, b]);
    let mut m = ElementMap::default();
    let id = id_of(&read(&p, &mut m), "\"To\"");
    p.show(W, 1);
    assert!(matches!(recheck(&p, &m, id), Recheck::Ok(_)));
}

#[test]
fn recheck_refuses_after_relaunch() {
    let win = RawNode::new(Handle(1), "AXWindow", "W").with_children(vec![RawNode::new(Handle(2), "AXButton", "Export")]);
    let p = app(vec![win]);
    let mut m = ElementMap::default();
    let id = id_of(&read(&p, &mut m), "Export");
    p.relaunch(W);
    match recheck(&p, &m, id) {
        Recheck::Refused { reason } => assert!(reason.contains("restarted"), "{reason}"),
        r => panic!("{r:?}"),
    }
}

#[test]
fn recheck_refuses_invalid_handle() {
    let win = RawNode::new(Handle(1), "AXWindow", "W").with_children(vec![RawNode::new(Handle(2), "AXButton", "Export")]);
    let p = app(vec![win]);
    let mut m = ElementMap::default();
    let id = id_of(&read(&p, &mut m), "Export");
    p.invalidate(Handle(2));
    match recheck(&p, &m, id) {
        Recheck::Refused { reason } => assert!(reason.contains("no longer on screen"), "{reason}"),
        r => panic!("{r:?}"),
    }
}
