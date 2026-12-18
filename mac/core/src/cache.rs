//! The step cache (spec 7.1): how a step that worked was resolved, so a repeat skips the model. The key is the app
//! (bundle and version), the kind of window and the step's wording; the value is how to find the element again and a
//! fingerprint of the window. A hit counts only if the window still looks the same, and the element still passes the
//! re-check. Never typed text, values or passwords: `FindBy` has no place for them.

use crate::platform::RawNode;
use serde::{Deserialize, Serialize};
use std::collections::hash_map::DefaultHasher;
use std::collections::BTreeSet;
use std::hash::{Hash, Hasher};

pub const CACHE_MIN_SIMILARITY: f32 = 0.8;
/// Entries unused for 30 days are dropped.
pub const EXPIRE_MS: i64 = 30 * 24 * 3600 * 1000;

#[derive(Clone, Debug, PartialEq, Eq, Hash, Serialize, Deserialize)]
pub struct CacheKey {
    pub bundle: String,
    pub version: String,
    pub window_kind: String,
    pub wording: String,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum FindBy {
    Identifier(String),
    RoleName { role: String, name: String, ancestors: Vec<String> },
    Menu(Vec<String>),
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Fingerprint(pub Vec<u64>);

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct CacheEntry {
    pub key: CacheKey,
    pub find: FindBy,
    pub fingerprint: Fingerprint,
    /// ms since the epoch
    pub last_used: i64,
    pub hits: u32,
}

const NAMED: &[&str] = &["AXButton", "AXMenuButton", "AXPopUpButton", "AXCheckBox", "AXRadioButton", "AXTextField", "AXTextArea", "AXComboBox", "AXLink", "AXTabGroup", "AXHeading", "AXToolbar", "AXSheet", "AXMenuItem"];

/// The window's named controls and headings, hashed, as a set (order-free).
pub fn fingerprint(n: &RawNode) -> Fingerprint {
    let mut set = BTreeSet::new();
    n.walk(&mut |x, _| {
        if NAMED.contains(&x.role.as_str()) && !x.name.trim().is_empty() {
            let mut h = DefaultHasher::new();
            (&x.role, x.name.trim()).hash(&mut h);
            set.insert(h.finish());
        }
    });
    Fingerprint(set.into_iter().collect())
}

/// Jaccard similarity of two fingerprints (1.0 when both are empty).
pub fn similar(a: &Fingerprint, b: &Fingerprint) -> f32 {
    let (x, y): (BTreeSet<_>, BTreeSet<_>) = (a.0.iter().collect(), b.0.iter().collect());
    let union = x.union(&y).count();
    if union == 0 {
        return 1.0;
    }
    x.intersection(&y).count() as f32 / union as f32
}

/// The kind of window: its role and title with numbers and quoted names replaced, so "Invoice 2041 — “Acme”" and
/// "Invoice 17 — “Beta”" are one kind.
pub fn window_kind(role: &str, title: &str) -> String {
    let mut out = String::new();
    let mut quoted = false;
    let mut last_hash = false;
    for c in title.chars() {
        match c {
            '“' | '"' | '«' if !quoted => quoted = true,
            '”' | '"' | '»' if quoted => {
                quoted = false;
                if !last_hash {
                    out.push('#');
                }
                last_hash = true;
            }
            _ if quoted => {}
            c if c.is_ascii_digit() => {
                if !last_hash {
                    out.push('#');
                }
                last_hash = true;
            }
            c => {
                out.push(c);
                last_hash = false;
            }
        }
    }
    format!("{role} {}", out.trim())
}
