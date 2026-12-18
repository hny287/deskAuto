#![allow(non_upper_case_globals)]
// Raw AXUIElementRefs here always come from our own accessibility calls, never from callers outside this crate.
#![allow(clippy::not_unsafe_ptr_arg_deref)]
//! Accessibility reads and actions (spec 8, 9). Each element read keeps a retained AXUIElementRef behind a `Handle`;
//! the same element (CFEqual) always gets the same handle, so ids stay stable across reads. Every app gets a short
//! messaging timeout and every read a time budget, so a hung app cannot block a run.

use crate::ffi::*;
use core_foundation::array::CFArray;
use core_foundation::base::{CFType, TCFType};
use core_foundation::boolean::CFBoolean;
use core_foundation::number::CFNumber;
use core_foundation::string::CFString;
use core_foundation_sys::base::{CFEqual, CFGetTypeID, CFHash, CFRelease, CFRetain, CFTypeRef};
use deskauto_core::platform::*;
use std::collections::HashMap;
use std::sync::Mutex;
use std::time::{Duration, Instant};

/// A retained AXUIElementRef.
pub struct AxRef(pub AXUIElementRef);
unsafe impl Send for AxRef {}
unsafe impl Sync for AxRef {}
impl Drop for AxRef {
    fn drop(&mut self) {
        if !self.0.is_null() {
            unsafe { CFRelease(self.0) }
        }
    }
}
impl AxRef {
    /// Take ownership of a +1 reference (from a Create or Copy call).
    pub fn created(r: AXUIElementRef) -> Option<AxRef> {
        (!r.is_null()).then_some(AxRef(r))
    }
    /// Retain a reference we do not own (an item of a CFArray).
    pub fn retained(r: AXUIElementRef) -> AxRef {
        unsafe { CFRetain(r) };
        AxRef(r)
    }
}

pub const APP_TIMEOUT_S: f32 = 0.25;
const MAX_NODES: usize = 5000;
const MAX_DEPTH: usize = 60;

/// Handles for elements, by CFEqual identity.
#[derive(Default)]
pub struct Slab {
    next: u64,
    by_handle: HashMap<Handle, AxRef>,
    by_hash: HashMap<usize, Vec<Handle>>,
}

impl Slab {
    pub fn intern(&mut self, r: AxRef) -> Handle {
        let hash = unsafe { CFHash(r.0 as CFTypeRef) } as usize;
        if let Some(hs) = self.by_hash.get(&hash) {
            for h in hs {
                if let Some(e) = self.by_handle.get(h) {
                    if unsafe { CFEqual(e.0 as CFTypeRef, r.0 as CFTypeRef) } != 0 {
                        return *h;
                    }
                }
            }
        }
        self.next += 1;
        let h = Handle(self.next);
        self.by_hash.entry(hash).or_default().push(h);
        self.by_handle.insert(h, r);
        h
    }
    pub fn get(&self, h: &Handle) -> Option<AXUIElementRef> {
        self.by_handle.get(h).map(|r| r.0)
    }
    pub fn clear(&mut self) {
        self.by_handle.clear();
        self.by_hash.clear();
    }
}

pub struct Ax {
    pub slab: Mutex<Slab>,
    timeouts_set: Mutex<std::collections::HashSet<pid_t>>,
}

fn cfs(s: &str) -> CFString {
    CFString::new(s)
}

/// Read one attribute; `None` when it is missing or has no value.
pub fn attr(e: AXUIElementRef, name: &str) -> Result<Option<CFType>> {
    let mut v: CFTypeRef = std::ptr::null();
    let err = unsafe { AXUIElementCopyAttributeValue(e, cfs(name).as_concrete_TypeRef(), &mut v) };
    match err {
        kAXErrorSuccess if !v.is_null() => Ok(Some(unsafe { CFType::wrap_under_create_rule(v) })),
        kAXErrorSuccess | kAXErrorNoValue | kAXErrorAttributeUnsupported | kAXErrorFailure | kAXErrorIllegalArgument => Ok(None),
        kAXErrorInvalidUIElement => Err(PlatformError::Invalid),
        kAXErrorCannotComplete => Err(PlatformError::Timeout),
        kAXErrorAPIDisabled => Err(PlatformError::Denied("DeskAuto needs the Accessibility permission".into())),
        e => Err(PlatformError::Other(format!("accessibility error {e}"))),
    }
}

fn ax_ok(err: AXError) -> Result<()> {
    match err {
        kAXErrorSuccess => Ok(()),
        kAXErrorInvalidUIElement => Err(PlatformError::Invalid),
        kAXErrorCannotComplete => Err(PlatformError::Timeout),
        kAXErrorAPIDisabled => Err(PlatformError::Denied("DeskAuto needs the Accessibility permission".into())),
        e => Err(PlatformError::Other(format!("accessibility error {e}"))),
    }
}

pub fn as_string(v: &CFType) -> Option<String> {
    if let Some(s) = v.downcast::<CFString>() {
        return Some(s.to_string());
    }
    if let Some(n) = v.downcast::<CFNumber>() {
        return n.to_f64().map(|f| if f.fract() == 0.0 { format!("{}", f as i64) } else { format!("{f}") });
    }
    if let Some(b) = v.downcast::<CFBoolean>() {
        return Some(if bool::from(b) { "on".into() } else { "off".into() });
    }
    None
}

fn as_bool(v: &CFType) -> Option<bool> {
    v.downcast::<CFBoolean>().map(bool::from).or_else(|| v.downcast::<CFNumber>().and_then(|n| n.to_i64()).map(|n| n != 0))
}

fn ax_value<T: Default>(v: &CFType, kind: u32) -> Option<T> {
    unsafe {
        if CFGetTypeID(v.as_CFTypeRef()) != AXValueGetTypeID() || AXValueGetType(v.as_CFTypeRef()) != kind {
            return None;
        }
        let mut out = T::default();
        (AXValueGetValue(v.as_CFTypeRef(), kind, &mut out as *mut T as *mut _) != 0).then_some(out)
    }
}

/// The items of a CFArray value.
pub fn items(v: &CFType) -> Option<Vec<CFType>> {
    unsafe {
        if CFGetTypeID(v.as_CFTypeRef()) != core_foundation_sys::array::CFArrayGetTypeID() {
            return None;
        }
        let a: CFArray<CFType> = CFArray::wrap_under_get_rule(v.as_CFTypeRef() as _);
        Some(a.iter().map(|x| x.clone()).collect())
    }
}

fn is_ax_element(v: &CFType) -> bool {
    unsafe { CFGetTypeID(v.as_CFTypeRef()) == AXUIElementGetTypeID() }
}

const ATTRS: [&str; 13] = [
    "AXRole", "AXSubrole", "AXTitle", "AXDescription", "AXValue", "AXHelp", "AXIdentifier", "AXEnabled", "AXFocused", "AXSelected", "AXPosition", "AXSize", "AXChildren",
];

/// The attributes of one element in one call; errors come back per attribute as AXValues and count as missing.
fn attrs(e: AXUIElementRef) -> Result<Vec<Option<CFType>>> {
    let names = CFArray::from_CFTypes(&ATTRS.iter().map(|a| cfs(a)).collect::<Vec<_>>());
    let mut out: core_foundation_sys::array::CFArrayRef = std::ptr::null();
    ax_ok(unsafe { AXUIElementCopyMultipleAttributeValues(e, names.as_concrete_TypeRef(), 0, &mut out) })?;
    if out.is_null() {
        return Err(PlatformError::Invalid);
    }
    let arr: CFArray<CFType> = unsafe { CFArray::wrap_under_create_rule(out) };
    Ok(arr
        .iter()
        .map(|v| {
            let v: CFType = v.clone();
            if ax_value::<i32>(&v, kAXValueAXErrorType).is_some() {
                None
            } else {
                Some(v)
            }
        })
        .collect())
}

fn layer_of(role: &str, subrole: Option<&str>) -> Layer {
    match (role, subrole) {
        ("AXMenu", _) => Layer::Menu,
        ("AXPopover", _) => Layer::Popover,
        ("AXSheet", _) => Layer::Sheet,
        (_, Some("AXDialog")) | (_, Some("AXSystemDialog")) | (_, Some("AXFloatingWindow")) if role == "AXWindow" => Layer::Dialog,
        _ => Layer::Window,
    }
}

pub struct Budget {
    pub until: Instant,
    pub nodes: usize,
    pub cut: bool,
}

impl Budget {
    pub fn new(d: Duration) -> Self {
        Budget { until: Instant::now() + d, nodes: 0, cut: false }
    }
    fn spent(&mut self) -> bool {
        if self.nodes >= MAX_NODES || Instant::now() >= self.until {
            self.cut = true;
        }
        self.cut
    }
}

impl Ax {
    pub fn new() -> Self {
        Ax { slab: Mutex::new(Slab::default()), timeouts_set: Mutex::new(Default::default()) }
    }

    pub fn app(&self, pid: pid_t) -> Option<AxRef> {
        let a = AxRef::created(unsafe { AXUIElementCreateApplication(pid) })?;
        if self.timeouts_set.lock().unwrap().insert(pid) {
            unsafe { AXUIElementSetMessagingTimeout(a.0, APP_TIMEOUT_S) };
        }
        Some(a)
    }

    /// One element and (to `depth`) its children, within the budget.
    pub fn node(&self, e: AXUIElementRef, depth: usize, b: &mut Budget) -> Result<RawNode> {
        b.nodes += 1;
        let v = attrs(e)?;
        let s = |i: usize| v[i].as_ref().and_then(as_string);
        let role = s(0).unwrap_or_default();
        let subrole = s(1);
        let title = s(2).unwrap_or_default();
        let name = if title.trim().is_empty() { s(3).unwrap_or_default() } else { title };
        let secure = subrole.as_deref() == Some("AXSecureTextField");
        let pos: Option<CGPoint> = v[10].as_ref().and_then(|x| ax_value(x, kAXValueCGPointType));
        let size: Option<CGSize> = v[11].as_ref().and_then(|x| ax_value(x, kAXValueCGSizeType));
        let frame = match (pos, size) {
            (Some(p), Some(z)) => Some(Rect { x: p.x, y: p.y, w: z.width, h: z.height }),
            _ => None,
        };
        let handle = self.slab.lock().unwrap().intern(AxRef::retained(e));
        let mut n = RawNode::new(handle, &role, &name);
        n.subrole = subrole.clone();
        n.value = if secure { None } else { s(4) };
        n.help = s(5);
        n.identifier = s(6);
        n.enabled = v[7].as_ref().and_then(as_bool).unwrap_or(true);
        n.focused = v[8].as_ref().and_then(as_bool).unwrap_or(false);
        n.selected = v[9].as_ref().and_then(as_bool).unwrap_or(false);
        n.secure = secure;
        n.editable = !secure && matches!(role.as_str(), "AXTextField" | "AXTextArea" | "AXComboBox" | "AXSearchField");
        n.frame = frame;
        n.layer = layer_of(&role, subrole.as_deref());
        if depth < MAX_DEPTH {
            if let Some(kids) = v[12].as_ref().and_then(items) {
                for k in kids {
                    if b.spent() {
                        break;
                    }
                    if !is_ax_element(&k) {
                        continue;
                    }
                    match self.node(k.as_CFTypeRef(), depth + 1, b) {
                        Ok(c) => n.children.push(c),
                        Err(PlatformError::Invalid) => {}
                        Err(PlatformError::Timeout) => {
                            b.cut = true;
                            break;
                        }
                        Err(e) => return Err(e),
                    }
                }
            }
        }
        Ok(n)
    }

    pub fn element(&self, h: &Handle) -> Option<AxRef> {
        self.slab.lock().unwrap().get(h).map(AxRef::retained)
    }

    pub fn window_id(e: AXUIElementRef) -> Option<u32> {
        let mut id: CGWindowID = 0;
        (unsafe { _AXUIElementGetWindow(e, &mut id) } == kAXErrorSuccess && id != 0).then_some(id)
    }

    /// The accessibility window for a CGWindowID.
    pub fn window(&self, pid: pid_t, w: WindowId) -> Result<AxRef> {
        let app = self.app(pid).ok_or(PlatformError::Invalid)?;
        let wins = attr(app.0, "AXWindows")?.as_ref().and_then(items).ok_or(PlatformError::Invalid)?;
        for x in wins {
            if is_ax_element(&x) && Self::window_id(x.as_CFTypeRef()) == Some(w.0) {
                return Ok(AxRef::retained(x.as_CFTypeRef()));
            }
        }
        Err(PlatformError::Invalid)
    }

    pub fn tree(&self, pid: pid_t, w: WindowId, budget: Duration) -> Result<(RawNode, bool)> {
        let win = self.window(pid, w)?;
        let mut b = Budget::new(budget);
        let n = self.node(win.0, 0, &mut b)?;
        Ok((n, b.cut))
    }

    pub fn refresh(&self, h: &Handle) -> Result<Option<RawNode>> {
        let Some(e) = self.element(h) else { return Ok(None) };
        let mut b = Budget::new(Duration::from_millis(500));
        match self.node_shallow(e.0, &mut b) {
            Ok(n) => Ok(Some(n)),
            Err(PlatformError::Invalid) => Ok(None),
            Err(x) => Err(x),
        }
    }

    /// The element and four levels below it (enough for a row's text).
    fn node_shallow(&self, e: AXUIElementRef, b: &mut Budget) -> Result<RawNode> {
        self.node(e, MAX_DEPTH - 4, b)
    }

    pub fn perform(&self, h: &Handle, a: AxAction) -> Result<()> {
        let e = self.element(h).ok_or(PlatformError::Invalid)?;
        let name = match a {
            AxAction::Press => "AXPress",
            AxAction::Confirm => "AXConfirm",
            AxAction::Cancel => "AXCancel",
            AxAction::ShowMenu => "AXShowMenu",
            AxAction::Increment => "AXIncrement",
            AxAction::Decrement => "AXDecrement",
            AxAction::ScrollToVisible => "AXScrollToVisible",
            AxAction::Raise => "AXRaise",
        };
        ax_ok(unsafe { AXUIElementPerformAction(e.0, cfs(name).as_concrete_TypeRef()) })
    }

    pub fn set(&self, h: &Handle, attribute: &str, v: &CFType) -> Result<()> {
        let e = self.element(h).ok_or(PlatformError::Invalid)?;
        ax_ok(unsafe { AXUIElementSetAttributeValue(e.0, cfs(attribute).as_concrete_TypeRef(), v.as_CFTypeRef()) })
    }

    pub fn set_app_bool(&self, pid: pid_t, attribute: &str, on: bool) -> Result<()> {
        let app = self.app(pid).ok_or(PlatformError::Invalid)?;
        let v = if on { CFBoolean::true_value() } else { CFBoolean::false_value() };
        ax_ok(unsafe { AXUIElementSetAttributeValue(app.0, cfs(attribute).as_concrete_TypeRef(), v.as_CFTypeRef()) })
    }

    /// The element under a screen point, its pid and its window id.
    pub fn at(&self, p: (f64, f64)) -> Result<Option<(pid_t, Option<u32>, RawNode)>> {
        let sys = AxRef::created(unsafe { AXUIElementCreateSystemWide() }).ok_or(PlatformError::Invalid)?;
        let mut e: AXUIElementRef = std::ptr::null();
        let err = unsafe { AXUIElementCopyElementAtPosition(sys.0, p.0 as f32, p.1 as f32, &mut e) };
        if err != kAXErrorSuccess {
            return if err == kAXErrorCannotComplete { Err(PlatformError::Timeout) } else { Ok(None) };
        }
        let e = AxRef::created(e).ok_or(PlatformError::Invalid)?;
        let mut pid: pid_t = 0;
        ax_ok(unsafe { AXUIElementGetPid(e.0, &mut pid) })?;
        let win = attr(e.0, "AXWindow")?.filter(is_ax_element).and_then(|w| Self::window_id(w.as_CFTypeRef()));
        let mut b = Budget::new(Duration::from_millis(300));
        let n = self.node(e.0, MAX_DEPTH, &mut b)?;
        Ok(Some((pid, win, n)))
    }

    pub fn menu_bar(&self, pid: pid_t, budget: Duration) -> Result<RawNode> {
        let app = self.app(pid).ok_or(PlatformError::Invalid)?;
        let bar = attr(app.0, "AXMenuBar")?.filter(is_ax_element).ok_or(PlatformError::Invalid)?;
        let mut b = Budget::new(budget);
        self.node(bar.as_CFTypeRef(), 0, &mut b)
    }

    pub fn clear(&self) {
        self.slab.lock().unwrap().clear();
    }
}

impl Default for Ax {
    fn default() -> Self {
        Self::new()
    }
}

pub fn trusted() -> bool {
    unsafe { AXIsProcessTrusted() != 0 }
}
