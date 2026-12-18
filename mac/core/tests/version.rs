#[test]
fn core_builds() {
    assert_eq!(deskauto_core::VERSION, env!("CARGO_PKG_VERSION"));
}
