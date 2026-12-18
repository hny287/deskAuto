//! The macOS side of the seam. Everything here is `cfg(target_os = "macos")`; on other systems the crate is empty so
//! the workspace still builds (CI builds it for real on macOS runners).
#![cfg(target_os = "macos")]
