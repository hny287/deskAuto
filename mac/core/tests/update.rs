use deskauto_core::update::{newer, sha256_hex, sum_for, verify};

#[test]
fn version_compare() {
    assert!(newer("1.0.10", "1.0.9"));
    assert!(newer("mac-v0.2.0", "0.1.9"));
    assert!(!newer("1.0.0", "1.0.0"));
    assert!(!newer("0.9.9", "1.0.0"));
    assert!(!newer("garbage", "1.0.0"));
}
#[test]
fn checksum_mismatch_refused() {
    let zip = b"the app";
    let good = sha256_hex(zip);
    let sums = format!("{good}  DeskAuto.zip\nabcd  DeskAuto.dmg\n");
    assert_eq!(sum_for(&sums, "DeskAuto.zip").as_deref(), Some(good.as_str()));
    assert!(verify(zip, &good).is_ok());
    assert!(verify(b"tampered", &good).unwrap_err().contains("does not match"));
    assert!(sum_for(&sums, "Other.zip").is_none());
}
