//! The in-app updater's checks (spec 12): is a release newer, and is the download the one its SHA256SUMS names.
//! (Authenticity comes from the code signature: the app installs an update only when it is signed with the same
//! stable DeskAuto certificate as itself.)

use sha2::{Digest, Sha256};

fn parts(v: &str) -> Option<Vec<u64>> {
    let v = v.trim().trim_start_matches("mac-v").trim_start_matches('v');
    v.split('.').map(|p| p.parse().ok()).collect()
}

/// `a` is a newer version than `b` (both like 1.2.3, optionally "v" or "mac-v" first).
pub fn newer(a: &str, b: &str) -> bool {
    match (parts(a), parts(b)) {
        (Some(x), Some(y)) => x > y,
        _ => false,
    }
}

pub fn sha256_hex(data: &[u8]) -> String {
    Sha256::digest(data).iter().map(|b| format!("{b:02x}")).collect()
}

/// The checksum for `file` in a SHA256SUMS text ("<hex>  <name>" per line).
pub fn sum_for(sums: &str, file: &str) -> Option<String> {
    sums.lines().find_map(|l| {
        let mut it = l.split_whitespace();
        let (h, n) = (it.next()?, it.next()?);
        (n.trim_start_matches('*') == file).then(|| h.to_lowercase())
    })
}

pub fn verify(data: &[u8], expected_hex: &str) -> Result<(), String> {
    let got = sha256_hex(data);
    if got == expected_hex.to_lowercase() {
        Ok(())
    } else {
        Err(format!("The download does not match its checksum ({got} ≠ {expected_hex}): not installed."))
    }
}
