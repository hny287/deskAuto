//! Posting input (spec 9.3). Every event comes from one private event source whose user-data field carries DeskAuto's
//! tag, so the input tap knows our events from the user's. Background posts go to the app's process with the
//! window-routing fields set (the app acts without coming forward); Drive posts through the HID tap and moves the real
//! pointer. Keys and buttons held down are tracked and released on stop, pause or a crash.
#![allow(non_upper_case_globals)]

use crate::ffi::*;
use core_foundation_sys::base::CFRelease;
use deskauto_core::platform::{Pid, Posted, ProcId, WindowId};
use std::collections::HashSet;
use std::sync::Mutex;

/// "DESK": the user-data value on every event we post.
pub const TAG: i64 = 0x4445_534B;

struct Source(CGEventSourceRef);
unsafe impl Send for Source {}
unsafe impl Sync for Source {}

/// A button held down: (button, where, posted to).
type Held = Option<(u8, (f64, f64), Option<(Pid, WindowId)>)>;

pub struct Poster {
    src: Source,
    held_keys: Mutex<HashSet<u16>>,
    held_button: Mutex<Held>,
}

struct Ev(CGEventRef);
impl Drop for Ev {
    fn drop(&mut self) {
        if !self.0.is_null() {
            unsafe { CFRelease(self.0 as _) }
        }
    }
}

impl Default for Poster {
    fn default() -> Self {
        Self::new()
    }
}

impl Poster {
    pub fn new() -> Self {
        let src = unsafe { CGEventSourceCreate(kCGEventSourceStatePrivate) };
        unsafe { CGEventSourceSetUserData(src, TAG) };
        Poster { src: Source(src), held_keys: Mutex::new(HashSet::new()), held_button: Mutex::new(None) }
    }

    fn send(&self, e: &Ev, to: Option<(Pid, WindowId)>) {
        unsafe {
            CGEventSetIntegerValueField(e.0, kCGEventSourceUserData, TAG);
            match to {
                Some((pid, w)) => {
                    CGEventSetIntegerValueField(e.0, kCGMouseEventWindowUnderMousePointer, w.0 as i64);
                    CGEventSetIntegerValueField(e.0, kCGMouseEventWindowUnderMousePointerThatCanHandleThisEvent, w.0 as i64);
                    CGEventPostToPid(pid, e.0);
                }
                None => CGEventPost(kCGHIDEventTap, e.0),
            }
        }
    }

    fn mouse(&self, kind: u32, at: (f64, f64), button: u32) -> Ev {
        Ev(unsafe { CGEventCreateMouseEvent(self.src.0, kind, CGPoint { x: at.0, y: at.1 }, button) })
    }

    fn key(&self, code: u16, down: bool, flags: u64) -> Ev {
        let e = Ev(unsafe { CGEventCreateKeyboardEvent(self.src.0, code, down) });
        unsafe { CGEventSetFlags(e.0, flags) };
        e
    }

    /// Post one event. `background` = (process, window) to post to without bringing it forward.
    pub fn post(&self, e: &Posted, background: Option<(ProcId, WindowId)>) {
        let to = background.map(|(p, w)| (p.pid, w));
        match e {
            Posted::MouseMove { to: at } => {
                if to.is_none() {
                    self.send(&self.mouse(kCGEventMouseMoved, *at, 0), None);
                }
            }
            Posted::Mouse { at, button, clicks, window } => {
                let to = to.or_else(|| background.map(|(p, _)| (p.pid, window.unwrap_or_default())));
                let (down, up, b) = if *button == 1 { (kCGEventRightMouseDown, kCGEventRightMouseUp, 1) } else { (kCGEventLeftMouseDown, kCGEventLeftMouseUp, 0) };
                if to.is_none() {
                    self.send(&self.mouse(kCGEventMouseMoved, *at, 0), None);
                }
                for n in 1..=(*clicks).max(1) {
                    let d = self.mouse(down, *at, b);
                    unsafe { CGEventSetIntegerValueField(d.0, kCGMouseEventClickState, n as i64) };
                    *self.held_button.lock().unwrap() = Some((*button, *at, to));
                    self.send(&d, to);
                    let u = self.mouse(up, *at, b);
                    unsafe { CGEventSetIntegerValueField(u.0, kCGMouseEventClickState, n as i64) };
                    self.send(&u, to);
                    *self.held_button.lock().unwrap() = None;
                }
            }
            Posted::Drag { from, to: dest } => {
                self.send(&self.mouse(kCGEventMouseMoved, *from, 0), None);
                *self.held_button.lock().unwrap() = Some((0, *from, None));
                self.send(&self.mouse(kCGEventLeftMouseDown, *from, 0), None);
                for i in 1..=12 {
                    let f = i as f64 / 12.0;
                    let p = (from.0 + (dest.0 - from.0) * f, from.1 + (dest.1 - from.1) * f);
                    self.send(&self.mouse(kCGEventLeftMouseDragged, p, 0), None);
                    std::thread::sleep(std::time::Duration::from_millis(16));
                }
                self.send(&self.mouse(kCGEventLeftMouseUp, *dest, 0), None);
                *self.held_button.lock().unwrap() = None;
            }
            Posted::Scroll { at, dy, dx } => {
                let e = Ev(unsafe { CGEventCreateScrollWheelEvent2(self.src.0, kCGScrollEventUnitLine, 2, *dy, *dx, 0) });
                if to.is_none() {
                    self.send(&self.mouse(kCGEventMouseMoved, *at, 0), None);
                }
                self.send(&e, to);
            }
            Posted::Key { code, flags, .. } => {
                self.held_keys.lock().unwrap().insert(*code);
                self.send(&self.key(*code, true, *flags), to);
                self.send(&self.key(*code, false, *flags), to);
                self.held_keys.lock().unwrap().remove(code);
            }
            Posted::Unicode { text } => {
                let units: Vec<u16> = text.encode_utf16().collect();
                for down in [true, false] {
                    let e = self.key(0, down, 0);
                    unsafe { CGEventKeyboardSetUnicodeString(e.0, units.len(), units.as_ptr()) };
                    self.send(&e, to);
                }
            }
        }
    }

    /// Release anything still held (a stop or crash in the middle of an action).
    pub fn release_held(&self) {
        for code in self.held_keys.lock().unwrap().drain() {
            self.send(&self.key(code, false, 0), None);
        }
        if let Some((button, at, to)) = self.held_button.lock().unwrap().take() {
            let (up, b) = if button == 1 { (kCGEventRightMouseUp, 1) } else { (kCGEventLeftMouseUp, 0) };
            self.send(&self.mouse(up, at, b), to);
        }
    }
}
