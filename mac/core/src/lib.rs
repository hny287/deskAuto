//! DeskAuto for Mac, the platform-free core: element ids and the re-check, the line format, safety rules, the guard,
//! approvals, settle, typing, the store and the step cache. macOS lives behind `platform::Platform`
//! (implemented in `deskauto-macos`); tests run on any OS against `fakes::FakePlatform`.

pub const VERSION: &str = env!("CARGO_PKG_VERSION");

pub mod platform;
#[cfg(any(test, feature = "fakes"))]
pub mod fakes;
pub mod elements;
pub mod lines;
pub mod approvals;
pub mod guard;
pub mod rules;
pub mod tools;
pub mod input;
pub mod settle;
pub mod clipboard;
pub mod typing;
pub mod cache;
#[cfg(feature = "store")]
pub mod store;
pub mod keys;
pub mod voice;
pub mod link;
pub mod mcp;

/// Base64 (standard alphabet), for pictures sent as JSON.
pub fn store_b64(data: &[u8]) -> String {
    const T: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(data.len().div_ceil(3) * 4);
    for c in data.chunks(3) {
        let n = (c[0] as u32) << 16 | (*c.get(1).unwrap_or(&0) as u32) << 8 | *c.get(2).unwrap_or(&0) as u32;
        out.push(T[(n >> 18) as usize & 63] as char);
        out.push(T[(n >> 12) as usize & 63] as char);
        out.push(if c.len() > 1 { T[(n >> 6) as usize & 63] as char } else { '=' });
        out.push(if c.len() > 2 { T[n as usize & 63] as char } else { '=' });
    }
    out
}
pub mod update;
