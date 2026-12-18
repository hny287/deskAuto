//! The general pasteboard, read and written as (type, bytes) pairs of its first item. Our own items carry
//! org.nspasteboard.TransientType so clipboard managers skip them.

use deskauto_core::platform::Clip;
use objc2_app_kit::NSPasteboard;
use objc2_foundation::{NSData, NSString};

pub const TRANSIENT: &str = "org.nspasteboard.TransientType";

pub fn read() -> Clip {
    let pb = NSPasteboard::generalPasteboard();
    let mut items = vec![];
    if let Some(list) = pb.pasteboardItems() {
        if let Some(first) = list.firstObject() {
            for t in first.types().iter() {
                if let Some(d) = first.dataForType(&t) {
                    items.push((t.to_string(), d.to_vec()));
                }
            }
        }
    }
    Clip { items }
}

pub fn write(c: &Clip, transient: bool) {
    let pb = NSPasteboard::generalPasteboard();
    pb.clearContents();
    for (t, bytes) in &c.items {
        pb.setData_forType(Some(&NSData::with_bytes(bytes)), &NSString::from_str(t));
    }
    if transient {
        pb.setData_forType(Some(&NSData::new()), &NSString::from_str(TRANSIENT));
    }
}
