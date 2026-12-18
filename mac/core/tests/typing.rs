use deskauto_core::clipboard::ClipGuard;
use deskauto_core::fakes::{FakeApp, FakePlatform, Logged};
use deskauto_core::platform::*;
use deskauto_core::typing::{plan_typing, verify_typed, Layout, TypePlan, FLAG_CMD, FLAG_SHIFT};

fn field(role: &str) -> RawNode {
    RawNode::new(Handle(2), role, "Field").editable()
}

#[test]
fn single_line_field_sets_value() {
    let p = plan_typing(&field("AXTextField"), "Q4 plan");
    assert_eq!(p.first(), Some(&TypePlan::SetValue));
}
#[test]
fn text_area_inserts_then_pastes_then_keys() {
    let p = plan_typing(&field("AXTextArea"), "hello");
    assert!(matches!(p.as_slice(), [TypePlan::InsertSelected, TypePlan::Paste, TypePlan::Keystrokes { .. }]), "{p:?}");
}
#[test]
fn long_text_pastes_first() {
    let long = "x".repeat(201);
    assert_eq!(plan_typing(&field("AXTextArea"), &long).first(), Some(&TypePlan::Paste));
    assert_eq!(plan_typing(&field("AXTextArea"), "a\nb").first(), Some(&TypePlan::Paste));
}
#[test]
fn never_types_into_secure_fields() {
    assert!(plan_typing(&field("AXTextField").secure(), "hunter2").is_empty());
}
#[test]
fn chunks_of_20() {
    let p = plan_typing(&field("AXTextArea"), "abcdefghijklmnopqrstuvwxyz0123456789ABCD");
    let Some(TypePlan::Keystrokes { chunks }) = p.last() else { panic!("{p:?}") };
    assert_eq!(chunks.len(), 2);
    assert!(chunks.iter().all(|c| c.chars().count() == 20));
    let emoji = plan_typing(&field("AXTextArea"), &"😀".repeat(25));
    let Some(TypePlan::Keystrokes { chunks }) = emoji.last() else { panic!() };
    assert_eq!(chunks[0].chars().count(), 20, "chunks count characters, not bytes");
}
#[test]
fn layout_german_z_y() {
    let de = Layout::from_table(&[('z', 16, 0), ('y', 6, 0), ('Z', 16, FLAG_SHIFT)]);
    assert_eq!(de.key_for('z'), Some((16, 0)));
    assert_eq!(de.key_for('Z'), Some((16, FLAG_SHIFT)));
    assert_eq!(de.key_for('q'), None, "not in this table");
}
#[test]
fn shortcut_uses_ascii_layout() {
    let de = Layout::from_table(&[('z', 16, 0), ('y', 6, 0)]);
    assert_eq!(de.shortcut("cmd+z"), Ok((6, FLAG_CMD)), "⌘Z is the US z key, whatever the layout");
    assert_eq!(de.shortcut("cmd+shift+t"), Ok((17, FLAG_CMD | FLAG_SHIFT)));
    assert_eq!(de.shortcut("return"), Ok((36, 0)));
    assert!(de.shortcut("cmd+nope").is_err());
}
#[test]
fn paste_restores_clipboard_on_abort() {
    let p = FakePlatform::new(vec![FakeApp::new(ProcId { pid: 1, started: 1 }, "x", "X", WindowId(1), vec![RawNode::new(Handle(1), "AXWindow", "W")])]);
    let mine = Clip { items: vec![("public.utf8-plain-text".into(), b"the user's text".to_vec())] };
    p.set_clip(mine.clone());
    p.fail_posts(true);
    let result = (|| -> Result<()> {
        let g = ClipGuard::new(&p);
        g.put(&Clip { items: vec![("public.utf8-plain-text".into(), b"pasted".to_vec())] });
        p.post(Posted::Key { code: 9, flags: FLAG_CMD, window: None }, None)?; // ⌘V fails: stop mid-paste
        Ok(())
    })();
    assert!(result.is_err());
    assert_eq!(p.clipboard(), mine, "the user's clipboard is back");
    assert!(p.log().contains(&Logged::Clipboard { transient: true }), "our item was marked transient");
}
#[test]
fn verify_reports_actual_value() {
    let before = field("AXTextField").value("");
    let after = field("AXTextField").value("Q4 pla");
    let e = verify_typed(&before, &after, "Q4 plan", false).unwrap_err();
    assert!(e.contains("now reads \"Q4 pla\""), "{e}");
    assert!(verify_typed(&before, &field("AXTextField").value("Q4 plan"), "Q4 plan", false).is_ok());
    assert!(verify_typed(&before, &field("AXTextArea").value("it’s here"), "it's here", false).is_ok(), "smart quotes are expected");
    assert!(verify_typed(&before, &before, "x", true).is_ok(), "no readback, but a second signal (e.g. a secure field) confirms");
}
