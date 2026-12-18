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
