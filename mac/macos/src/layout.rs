//! The current keyboard layout as a character → (key code, flags) table (spec 9.3), from the input source's Unicode
//! layout data, for typing by keys on any layout. Rebuilt whenever the input source changes.
#![allow(non_upper_case_globals)]

use crate::ffi::*;
use core_foundation_sys::base::CFRelease;
use core_foundation_sys::data::{CFDataGetBytePtr, CFDataRef};
use deskauto_core::typing::{Layout, FLAG_ALT, FLAG_SHIFT};

/// (modifier state for UCKeyTranslate, the CGEvent flags that produce it)
const MODS: [(u32, u64); 4] = [(0, 0), (2, FLAG_SHIFT), (8, FLAG_ALT), (10, FLAG_SHIFT | FLAG_ALT)];

pub fn current_table() -> Vec<(char, u16, u64)> {
    let mut out = vec![];
    unsafe {
        let src = TISCopyCurrentKeyboardLayoutInputSource();
        if src.is_null() {
            return out;
        }
        let data = TISGetInputSourceProperty(src, kTISPropertyUnicodeKeyLayoutData) as CFDataRef;
        if !data.is_null() {
            let layout = CFDataGetBytePtr(data) as *const std::ffi::c_void;
            let kbd = LMGetKbdType() as u32;
            for (state, flags) in MODS {
                for code in 0u16..128 {
                    let mut dead = 0u32;
                    let mut len = 0usize;
                    let mut buf = [0u16; 4];
                    let err = UCKeyTranslate(layout, code, kUCKeyActionDisplay, state, kbd, kUCKeyTranslateNoDeadKeysMask, &mut dead, buf.len(), &mut len, buf.as_mut_ptr());
                    if err != 0 || len != 1 {
                        continue;
                    }
                    if let Some(c) = char::from_u32(buf[0] as u32).filter(|c| !c.is_control()) {
                        if !out.iter().any(|(x, _, _)| *x == c) {
                            out.push((c, code, flags));
                        }
                    }
                }
            }
        }
        CFRelease(src as _);
    }
    out
}

pub fn current() -> Layout {
    Layout::from_table(&current_table())
}
