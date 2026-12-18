use deskauto_core::cache::{fingerprint, similar, window_kind, CacheEntry, CacheKey, FindBy, Fingerprint, CACHE_MIN_SIMILARITY, EXPIRE_MS};
use deskauto_core::platform::{Handle, RawNode};
use deskauto_core::store::Store;

fn store() -> (std::path::PathBuf, Store) {
    let d = std::env::temp_dir().join(format!("deskauto-cache-{}-{}", std::process::id(), rand()));
    std::fs::create_dir_all(&d).unwrap();
    let s = Store::open(&d).unwrap();
    (d, s)
}
fn rand() -> u128 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_nanos()
}
fn key() -> CacheKey {
    CacheKey { bundle: "com.apple.Notes".into(), version: "4.11".into(), window_kind: "AXWindow #".into(), wording: "Export as PDF".into() }
}
fn fp(v: &[u64]) -> Fingerprint {
    Fingerprint(v.to_vec())
}
fn entry(f: Fingerprint, at: i64) -> CacheEntry {
    CacheEntry { key: key(), find: FindBy::Menu(vec!["File".into(), "Export as PDF…".into()]), fingerprint: f, last_used: at, hits: 0 }
}

#[test]
fn fingerprint_uses_named_controls_and_is_order_free() {
    let a = RawNode::new(Handle(1), "AXWindow", "Q4").with_children(vec![RawNode::new(Handle(2), "AXButton", "Share"), RawNode::new(Handle(3), "AXButton", "Export")]);
    let b = RawNode::new(Handle(9), "AXWindow", "Q4").with_children(vec![RawNode::new(Handle(8), "AXButton", "Export"), RawNode::new(Handle(7), "AXButton", "Share")]);
    assert_eq!(fingerprint(&a), fingerprint(&b));
    assert_eq!(similar(&fingerprint(&a), &fingerprint(&b)), 1.0);
}
#[test]
fn window_kind_hides_numbers_and_names() {
    assert_eq!(window_kind("AXWindow", "Invoice 2041 — “Acme”"), window_kind("AXWindow", "Invoice 17 — “Beta”"));
}
#[test]
fn cache_hit_needs_similarity() {
    let (_d, s) = store();
    let base: Vec<u64> = (0..20).collect();
    s.cache_record(&entry(fp(&base), 1000)).unwrap();
    let close: Vec<u64> = (0..17).chain(100..102).collect(); // 17 shared of 22 → 0.77
    let closer: Vec<u64> = (0..19).chain(100..101).collect(); // 19 of 21 → 0.90
    assert!(similar(&fp(&base), &fp(&close)) < CACHE_MIN_SIMILARITY);
    assert!(s.cache_lookup(&key(), &fp(&close), 2000).unwrap().is_none());
    let hit = s.cache_lookup(&key(), &fp(&closer), 2000).unwrap().expect("hit");
    assert_eq!(hit.hits, 1);
    assert_eq!(hit.find, FindBy::Menu(vec!["File".into(), "Export as PDF…".into()]));
}
#[test]
fn cache_expires_after_30_days_unused() {
    let (_d, s) = store();
    s.cache_record(&entry(fp(&[1, 2, 3]), 0)).unwrap();
    assert!(s.cache_lookup(&key(), &fp(&[1, 2, 3]), EXPIRE_MS + 1).unwrap().is_none());
    assert_eq!(s.cache_stats().unwrap().0, 0, "expired entries are removed");
}
#[test]
fn cache_never_stores_values() {
    let (d, s) = store();
    let mut e = entry(fp(&[1]), 0);
    e.key.wording = "Type into the To field".into();
    e.find = FindBy::RoleName { role: "AXTextField".into(), name: "To".into(), ancestors: vec!["Header".into()] };
    s.cache_record(&e).unwrap();
    drop(s);
    let bytes = std::fs::read(d.join("deskauto.db")).unwrap();
    assert!(!String::from_utf8_lossy(&bytes).contains("team@example.com"));
}
#[test]
fn cache_clear_per_app() {
    let (_d, s) = store();
    s.cache_record(&entry(fp(&[1]), 0)).unwrap();
    let mut other = entry(fp(&[1]), 0);
    other.key.bundle = "com.apple.Safari".into();
    s.cache_record(&other).unwrap();
    s.cache_clear(Some("com.apple.Notes")).unwrap();
    assert_eq!(s.cache_stats().unwrap().0, 1);
    s.cache_clear(None).unwrap();
    assert_eq!(s.cache_stats().unwrap().0, 0);
}
