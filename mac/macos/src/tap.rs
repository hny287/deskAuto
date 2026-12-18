//! A listen-only input tap, running only while a task runs (spec 8): it reports the user's input (and ours, marked
//! `tagged`) to the input guard. macOS turns taps off when they are slow; this one turns itself back on.
#![allow(non_upper_case_globals)]

use crate::ffi::*;
use crate::input::TAG;
use crate::windows::cg_windows;
use core_foundation::base::TCFType;
use core_foundation::runloop::{kCFRunLoopCommonModes, CFRunLoop, CFRunLoopSource};
use core_foundation_sys::mach_port::CFMachPortCreateRunLoopSource;
use deskauto_core::input::UserInput;
use objc2_app_kit::NSWorkspace;
use std::ffi::c_void;

type Handler = Box<dyn Fn(UserInput) + Send + 'static>;

struct Ctx {
    on: Handler,
    tap: CFMachPortRef,
}

pub struct TapHandle {
    run_loop: CFRunLoop,
}

unsafe impl Send for TapHandle {}

impl TapHandle {
    pub fn stop(&self) {
        self.run_loop.stop();
    }
}

impl Drop for TapHandle {
    fn drop(&mut self) {
        self.stop();
    }
}

fn front_pid() -> Option<pid_t> {
    NSWorkspace::sharedWorkspace().frontmostApplication().map(|a| a.processIdentifier())
}

fn window_pid(w: i64) -> Option<pid_t> {
    (w > 0).then(|| cg_windows().into_iter().find(|c| c.id as i64 == w).map(|c| c.pid)).flatten()
}

extern "C" fn callback(_proxy: CGEventTapProxy, kind: u32, event: CGEventRef, user: *mut c_void) -> CGEventRef {
    let ctx = unsafe { &*(user as *const Ctx) };
    if kind == kCGEventTapDisabledByTimeout || kind == kCGEventTapDisabledByUserInput {
        unsafe { CGEventTapEnable(ctx.tap, true) };
        return event;
    }
    let tagged = unsafe { CGEventGetIntegerValueField(event, kCGEventSourceUserData) } == TAG;
    let e = match kind {
        kCGEventMouseMoved | kCGEventLeftMouseDragged => {
            let p = unsafe { CGEventGetLocation(event) };
            Some(UserInput::Move { at: (p.x, p.y), tagged })
        }
        kCGEventLeftMouseDown | kCGEventRightMouseDown | kCGEventOtherMouseDown => {
            let w = unsafe { CGEventGetIntegerValueField(event, kCGMouseEventWindowUnderMousePointer) };
            Some(UserInput::Click { tagged, window_proc: window_pid(w) })
        }
        kCGEventKeyDown | kCGEventFlagsChanged => {
            let code = unsafe { CGEventGetIntegerValueField(event, kCGKeyboardEventKeycode) } as u16;
            let flags = unsafe { CGEventGetFlags(event) };
            Some(UserInput::Key { code, flags, tagged, window_proc: front_pid() })
        }
        _ => None,
    };
    if let Some(e) = e {
        (ctx.on)(e);
    }
    event
}

/// Start the tap on its own thread; it stops when the handle is dropped. `None` when macOS refuses (no Input
/// Monitoring or Accessibility permission).
pub fn start(on: impl Fn(UserInput) + Send + 'static) -> Option<TapHandle> {
    let (tx, rx) = std::sync::mpsc::channel::<Option<CFRunLoop>>();
    std::thread::Builder::new()
        .name("deskauto-input-tap".into())
        .spawn(move || unsafe {
            let mask: u64 = [kCGEventMouseMoved, kCGEventLeftMouseDragged, kCGEventLeftMouseDown, kCGEventRightMouseDown, kCGEventOtherMouseDown, kCGEventKeyDown, kCGEventFlagsChanged]
                .iter()
                .fold(0, |m, k| m | (1u64 << k));
            let ctx = Box::into_raw(Box::new(Ctx { on: Box::new(on), tap: std::ptr::null_mut() }));
            let tap = CGEventTapCreate(kCGSessionEventTap, kCGHeadInsertEventTap, kCGEventTapOptionListenOnly, mask, callback, ctx as *mut c_void);
            if tap.is_null() {
                drop(Box::from_raw(ctx));
                let _ = tx.send(None);
                return;
            }
            (*ctx).tap = tap;
            let src = CFMachPortCreateRunLoopSource(std::ptr::null(), tap as _, 0);
            let source = CFRunLoopSource::wrap_under_create_rule(src);
            let rl = CFRunLoop::get_current();
            rl.add_source(&source, kCFRunLoopCommonModes);
            CGEventTapEnable(tap, true);
            let _ = tx.send(Some(rl.clone()));
            CFRunLoop::run_current();
            CGEventTapEnable(tap, false);
            core_foundation_sys::base::CFRelease(tap as _);
            drop(Box::from_raw(ctx));
        })
        .ok()?;
    rx.recv().ok().flatten().map(|run_loop| TapHandle { run_loop })
}
