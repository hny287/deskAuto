//! The user's clipboard is theirs: saved before a paste, our item marked transient (clipboard managers skip it),
//! and restored when the guard goes out of scope, also when the paste is stopped or fails half way.

use crate::platform::{Clip, Platform};

pub struct ClipGuard<'a> {
    p: &'a dyn Platform,
    saved: Clip,
}

impl<'a> ClipGuard<'a> {
    pub fn new(p: &'a dyn Platform) -> Self {
        ClipGuard { saved: p.clipboard(), p }
    }
    pub fn put(&self, c: &Clip) {
        self.p.set_clipboard(c, true);
    }
    pub fn text(s: &str) -> Clip {
        Clip { items: vec![("public.utf8-plain-text".into(), s.as_bytes().to_vec())] }
    }
}

impl Drop for ClipGuard<'_> {
    fn drop(&mut self) {
        self.p.set_clipboard(&self.saved, false);
    }
}
