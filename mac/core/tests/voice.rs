use deskauto_core::voice::{hints, sound_allowed, SOUNDS};

#[test]
fn hints_dedup_and_cap_100() {
    let apps = vec!["Notes".to_string(), "Mail".to_string(), "Notes".to_string()];
    let names: Vec<String> = (0..200).map(|i| format!("Button {i}")).chain(["Mail".to_string(), "".to_string(), "  ".to_string()]).collect();
    let h = hints(&apps, &names);
    assert_eq!(h.len(), 100);
    assert_eq!(&h[..2], &["Notes".to_string(), "Mail".to_string()], "apps first, once each");
    assert_eq!(h.iter().filter(|x| *x == "Mail").count(), 1);
    assert!(!h.iter().any(|x| x.trim().is_empty()));
}
#[test]
fn long_names_are_not_hints() {
    let h = hints(&[], &["Export".into(), "This is a whole paragraph of text that would never be said as a command".into()]);
    assert_eq!(h, vec!["Export".to_string()]);
}
#[test]
fn dnd_allows_only_needs() {
    for s in SOUNDS {
        assert_eq!(sound_allowed(s, true, true, false), *s == "needs", "{s}");
    }
}
#[test]
fn ui_sounds_off_mutes_all() {
    assert!(SOUNDS.iter().all(|s| !sound_allowed(s, false, false, false)));
    assert!(SOUNDS.iter().all(|s| !sound_allowed(s, true, false, true)), "muted in Settings");
    assert!(sound_allowed("done", true, false, false));
    assert!(!sound_allowed("nope", true, false, false));
}
