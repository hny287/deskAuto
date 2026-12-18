use deskauto_core::elements::ElementMap;
use deskauto_core::lines::render;
use deskauto_core::platform::*;

const P: ProcId = ProcId { pid: 42, started: 1 };
const W: WindowId = WindowId(7);

fn r(t: &RawNode) -> String {
    render(&mut ElementMap::default(), t, &P, W, None, true, false, 400).text
}

#[test]
fn dialog_first_with_its_text() {
    let t = RawNode::new(Handle(1), "AXWindow", "Untitled").frame(0.0, 0.0, 800.0, 600.0).with_children(vec![
        RawNode::new(Handle(2), "AXButton", "Share").frame(10.0, 10.0, 50.0, 20.0),
        RawNode::new(Handle(3), "AXSheet", "Save").layer(Layer::Sheet).frame(100.0, 50.0, 400.0, 200.0).with_children(vec![
            RawNode::new(Handle(4), "AXStaticText", "").value("Do you want to save the changes?"),
            RawNode::new(Handle(5), "AXButton", "Save").frame(400.0, 200.0, 60.0, 20.0),
        ]),
    ]);
    let text = r(&t);
    let sheet = text.find("## Sheet \"Save\"").expect(&text);
    let question = text.find("Do you want to save").unwrap();
    let save = text.find("button \"Save\"").unwrap();
    let window = text.find("## Window \"Untitled\"").unwrap();
    assert!(sheet < question && question < save && save < window, "{text}");
}

#[test]
fn secure_field_has_no_value() {
    let t = RawNode::new(Handle(1), "AXWindow", "Login").with_children(vec![RawNode::new(Handle(2), "AXTextField", "Password").secure().value("hunter2")]);
    let text = r(&t);
    assert!(text.contains("secure field \"Password\""), "{text}");
    assert!(!text.contains("hunter2"));
}

#[test]
fn unnamed_button_takes_tooltip() {
    let t = RawNode::new(Handle(1), "AXWindow", "Mail").with_children(vec![
        RawNode::new(Handle(2), "AXButton", "").help("Send"),
        RawNode::new(Handle(3), "AXToolbar", "Toolbar").with_children(vec![RawNode::new(Handle(4), "AXButton", "")]),
    ]);
    let text = r(&t);
    assert!(text.contains("button \"Send\""), "{text}");
    assert!(text.contains("button (in \"Toolbar\")"), "{text}");
}

#[test]
fn diff_marks_new_with_star() {
    let a = RawNode::new(Handle(1), "AXWindow", "W").with_children(vec![RawNode::new(Handle(2), "AXButton", "A")]);
    let b = RawNode::new(Handle(1), "AXWindow", "W").with_children(vec![RawNode::new(Handle(2), "AXButton", "A"), RawNode::new(Handle(3), "AXButton", "B")]);
    let mut m = ElementMap::default();
    let first = render(&mut m, &a, &P, W, None, true, false, 400);
    let second = render(&mut m, &b, &P, W, Some(&first), false, false, 400);
    assert!(second.text.lines().any(|l| l.starts_with("*[") && l.contains("\"B\"")), "{}", second.text);
    assert!(!second.text.contains("\"A\""), "unchanged lines are left out: {}", second.text);
    assert!(second.text.contains("(1 unchanged)"), "{}", second.text);
}

#[test]
fn budget_keeps_head_and_tail() {
    let rows = (0..1000).map(|i| RawNode::new(Handle(10 + i), "AXButton", &format!("Item {i}"))).collect();
    let t = RawNode::new(Handle(1), "AXWindow", "Big").with_children(rows);
    let text = r(&t);
    assert_eq!(text.lines().count(), 401, "380 head + marker + 20 tail");
    assert!(text.contains("… 601 more rows (mac_find to search)"));
    assert!(text.contains("\"Item 999\""));
}

#[test]
fn read_stops_at_budget_with_partial_marker() {
    let t = RawNode::new(Handle(1), "AXWindow", "Slow");
    let read = render(&mut ElementMap::default(), &t, &P, W, None, true, true, 400);
    assert!(read.truncated);
    assert!(read.text.contains("(the app stopped answering; partial)"));
}

#[test]
fn offscreen_marked() {
    let t = RawNode::new(Handle(1), "AXWindow", "W").frame(0.0, 0.0, 800.0, 600.0).with_children(vec![RawNode::new(Handle(2), "AXButton", "Far").frame(0.0, 2000.0, 50.0, 20.0)]);
    assert!(r(&t).contains("button \"Far\" (offscreen)"));
}

#[test]
fn values_and_states() {
    let t = RawNode::new(Handle(1), "AXWindow", "W").with_children(vec![RawNode::new(Handle(2), "AXTextField", "Name").editable().value("Ann"), {
        let mut b = RawNode::new(Handle(3), "AXButton", "OK");
        b.enabled = false;
        b
    }]);
    let text = r(&t);
    assert!(text.contains("text field \"Name\" = \"Ann\""), "{text}");
    assert!(text.contains("button \"OK\" (disabled)"), "{text}");
}

#[test]
fn fixture_dumps_render() {
    let dir = concat!(env!("CARGO_MANIFEST_DIR"), "/tests/fixtures");
    let mut n = 0;
    for e in std::fs::read_dir(dir).unwrap() {
        let p = e.unwrap().path();
        if p.to_string_lossy().ends_with(".tree.json") {
            let t: RawNode = serde_json::from_str(&std::fs::read_to_string(&p).unwrap()).unwrap();
            assert!(!r(&t).is_empty(), "{p:?}");
            n += 1;
        }
    }
    assert!(n >= 1, "at least one probe dump");
}
