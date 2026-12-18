//! Tell macOS DeskAuto is busy while a task runs, so App Nap and idle sleep do not slow it down (spec 8).

use objc2::rc::Retained;
use objc2::runtime::{NSObjectProtocol, ProtocolObject};
use objc2_foundation::{NSActivityOptions, NSProcessInfo, NSString};

pub struct Activity(Retained<ProtocolObject<dyn NSObjectProtocol>>);

// The token is only handed back to NSProcessInfo, which is thread-safe.
unsafe impl Send for Activity {}
unsafe impl Sync for Activity {}

impl Activity {
    pub fn begin(reason: &str) -> Self {
        let info = NSProcessInfo::processInfo();
        let token = info.beginActivityWithOptions_reason(NSActivityOptions::UserInitiated | NSActivityOptions::IdleSystemSleepDisabled, &NSString::from_str(reason));
        Activity(token)
    }
}

impl Drop for Activity {
    fn drop(&mut self) {
        unsafe { NSProcessInfo::processInfo().endActivity(&self.0) };
    }
}
