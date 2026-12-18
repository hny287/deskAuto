//! Windows (CGWindowList, front to back) and running apps (NSRunningApplication).

use crate::ffi::*;
use core_foundation::array::CFArray;
use core_foundation::base::{CFType, TCFType};
use core_foundation::dictionary::CFDictionary;
use core_foundation::number::CFNumber;
use core_foundation::string::CFString;
use deskauto_core::platform::*;
use objc2_app_kit::{NSApplicationActivationPolicy, NSRunningApplication, NSWorkspace};
use objc2_foundation::{NSBundle, NSString};

/// One on-screen window as CGWindowList reports it, front to back.
pub struct CgWindow {
    pub id: u32,
    pub pid: pid_t,
    pub layer: i64,
    pub title: String,
    pub owner: String,
    pub frame: Rect,
    pub on_screen: bool,
}

fn num(d: &CFDictionary<CFString, CFType>, k: &str) -> Option<i64> {
    d.find(CFString::new(k)).and_then(|v| v.downcast::<CFNumber>()).and_then(|n| n.to_i64())
}
fn text(d: &CFDictionary<CFString, CFType>, k: &str) -> String {
    d.find(CFString::new(k)).and_then(|v| v.downcast::<CFString>()).map(|s| s.to_string()).unwrap_or_default()
}

pub fn cg_windows() -> Vec<CgWindow> {
    let raw = unsafe { CGWindowListCopyWindowInfo(kCGWindowListOptionOnScreenOnly | kCGWindowListExcludeDesktopElements, kCGNullWindowID) };
    if raw.is_null() {
        return vec![];
    }
    let arr: CFArray<CFDictionary<CFString, CFType>> = unsafe { CFArray::wrap_under_create_rule(raw) };
    arr.iter()
        .filter_map(|d| {
            let mut r = CGRect::default();
            let bounds = d.find(CFString::new("kCGWindowBounds"))?;
            unsafe { CGRectMakeWithDictionaryRepresentation(bounds.as_CFTypeRef() as _, &mut r) };
            Some(CgWindow {
                id: num(&d, "kCGWindowNumber")? as u32,
                pid: num(&d, "kCGWindowOwnerPID")? as pid_t,
                layer: num(&d, "kCGWindowLayer").unwrap_or(0),
                title: text(&d, "kCGWindowName"),
                owner: text(&d, "kCGWindowOwnerName"),
                frame: Rect { x: r.origin.x, y: r.origin.y, w: r.size.width, h: r.size.height },
                on_screen: num(&d, "kCGWindowIsOnscreen").unwrap_or(1) != 0,
            })
        })
        .collect()
}

pub struct RunningApp {
    pub pid: pid_t,
    pub bundle: String,
    pub name: String,
    pub version: String,
    pub started: u64,
    pub active: bool,
}

pub fn running_apps() -> Vec<RunningApp> {
    let ws = NSWorkspace::sharedWorkspace();
    let apps = ws.runningApplications();
    apps.iter()
        .filter(|a| a.activationPolicy() == NSApplicationActivationPolicy::Regular)
        .map(|a| app_info(&a))
        .collect()
}

fn app_info(a: &NSRunningApplication) -> RunningApp {
    let bundle = a.bundleIdentifier().map(|s| s.to_string()).unwrap_or_default();
    let name = a.localizedName().map(|s| s.to_string()).unwrap_or_default();
    let started = a.launchDate().map(|d| (d.timeIntervalSince1970() * 1000.0) as u64).unwrap_or(0);
    let version = a
        .bundleURL()
        .and_then(|u| NSBundle::bundleWithURL(&u))
        .and_then(|b| b.objectForInfoDictionaryKey(&NSString::from_str("CFBundleShortVersionString")))
        .and_then(|v| v.downcast::<NSString>().ok())
        .map(|s| s.to_string())
        .unwrap_or_default();
    RunningApp { pid: a.processIdentifier(), bundle, name, version, started, active: a.isActive() }
}

/// The start time of a process, to tell a relaunch from the same process.
pub fn started(pid: pid_t) -> u64 {
    NSRunningApplication::runningApplicationWithProcessIdentifier(pid)
        .and_then(|a| a.launchDate())
        .map(|d| (d.timeIntervalSince1970() * 1000.0) as u64)
        .unwrap_or(0)
}
