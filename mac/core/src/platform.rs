//! The one seam between DeskAuto's logic and macOS: accessibility, windows, input, clipboard and screenshots.
//! `deskauto-macos` implements it for real; `fakes::FakePlatform` implements it for tests on any OS.

use serde::{Deserialize, Serialize};
use std::time::{Duration, Instant};

pub type Pid = i32;

/// A process, told apart from a later one with the same pid by its start time (spec 9.1).
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Serialize, Deserialize)]
pub struct ProcId {
    pub pid: Pid,
    pub started: u64,
}

/// A window's CGWindowID.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Hash, Serialize, Deserialize)]
pub struct WindowId(pub u32);

#[derive(Clone, Copy, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Rect {
    pub x: f64,
    pub y: f64,
    pub w: f64,
    pub h: f64,
}

impl Rect {
    pub fn contains(&self, (x, y): (f64, f64)) -> bool {
        x >= self.x && y >= self.y && x < self.x + self.w && y < self.y + self.h
    }
    pub fn center(&self) -> (f64, f64) {
        (self.x + self.w / 2.0, self.y + self.h / 2.0)
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct AppInfo {
    pub proc: ProcId,
    pub bundle: String,
    pub name: String,
    pub version: String,
    pub front: bool,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct WindowInfo {
    pub id: WindowId,
    pub proc: ProcId,
    pub title: String,
    pub frame: Rect,
    pub minimized: bool,
    pub on_screen: bool,
}

/// What is on top first: open menus, popovers, sheets and dialogs before the window behind (spec 9.2).
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Hash, PartialOrd, Ord, Serialize, Deserialize)]
pub enum Layer {
    Menu,
    Popover,
    Sheet,
    Dialog,
    #[default]
    Window,
}

/// An opaque reference to one accessibility element; macOS keeps the retained AXUIElementRef behind it.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Serialize, Deserialize)]
pub struct Handle(pub u64);

/// One accessibility element as read.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct RawNode {
    pub handle: Handle,
    pub role: String,
    #[serde(default)]
    pub subrole: Option<String>,
    pub name: String,
    #[serde(default)]
    pub value: Option<String>,
    #[serde(default)]
    pub help: Option<String>,
    #[serde(default)]
    pub identifier: Option<String>,
    #[serde(default = "yes")]
    pub enabled: bool,
    #[serde(default)]
    pub focused: bool,
    #[serde(default)]
    pub secure: bool,
    #[serde(default)]
    pub editable: bool,
    #[serde(default)]
    pub selected: bool,
    #[serde(default)]
    pub frame: Option<Rect>,
    #[serde(default)]
    pub layer: Layer,
    #[serde(default)]
    pub children: Vec<RawNode>,
}

fn yes() -> bool {
    true
}

impl RawNode {
    pub fn new(handle: Handle, role: &str, name: &str) -> Self {
        RawNode {
            handle,
            role: role.into(),
            subrole: None,
            name: name.into(),
            value: None,
            help: None,
            identifier: None,
            enabled: true,
            focused: false,
            secure: false,
            editable: false,
            selected: false,
            frame: None,
            layer: Layer::Window,
            children: vec![],
        }
    }
    pub fn with_children(mut self, c: Vec<RawNode>) -> Self {
        self.children = c;
        self
    }
    pub fn layer(mut self, l: Layer) -> Self {
        self.layer = l;
        self
    }
    pub fn value(mut self, v: &str) -> Self {
        self.value = Some(v.into());
        self
    }
    pub fn frame(mut self, x: f64, y: f64, w: f64, h: f64) -> Self {
        self.frame = Some(Rect { x, y, w, h });
        self
    }
    pub fn editable(mut self) -> Self {
        self.editable = true;
        self
    }
    pub fn secure(mut self) -> Self {
        self.secure = true;
        self
    }
    pub fn help(mut self, h: &str) -> Self {
        self.help = Some(h.into());
        self
    }
    /// Depth-first search by handle.
    pub fn find(&self, h: Handle) -> Option<&RawNode> {
        if self.handle == h {
            return Some(self);
        }
        self.children.iter().find_map(|c| c.find(h))
    }
    pub fn find_mut(&mut self, h: Handle) -> Option<&mut RawNode> {
        if self.handle == h {
            return Some(self);
        }
        self.children.iter_mut().find_map(|c| c.find_mut(h))
    }
    /// Every node, depth first, with its parent chain (outermost first).
    pub fn walk<'a>(&'a self, f: &mut impl FnMut(&'a RawNode, &[&'a RawNode])) {
        fn go<'a>(n: &'a RawNode, up: &mut Vec<&'a RawNode>, f: &mut impl FnMut(&'a RawNode, &[&'a RawNode])) {
            f(n, up);
            up.push(n);
            for c in &n.children {
                go(c, up, f);
            }
            up.pop();
        }
        go(self, &mut vec![], f);
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub enum AxAction {
    Press,
    Confirm,
    Cancel,
    ShowMenu,
    Increment,
    Decrement,
    ScrollToVisible,
    Raise,
}

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Clip {
    /// (uniform type identifier, bytes)
    pub items: Vec<(String, Vec<u8>)>,
}

/// An event DeskAuto posts; always tagged as ours (spec 9.3).
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub enum Posted {
    Mouse { at: (f64, f64), button: u8, clicks: u8, window: Option<WindowId> },
    MouseMove { to: (f64, f64) },
    Drag { from: (f64, f64), to: (f64, f64) },
    Scroll { at: (f64, f64), dy: i32, dx: i32 },
    Key { code: u16, flags: u64, window: Option<WindowId> },
    Unicode { text: String },
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
pub enum ShotTarget {
    Window(WindowId),
    Display(u32),
    Region(WindowId, Rect),
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Shot {
    pub png: Vec<u8>,
    pub w: u32,
    pub h: u32,
    pub window_frame: Option<Rect>,
    /// A hash of the pixels, to tell whether a region changed since (mac_click_at).
    pub hash: u64,
}

#[derive(Debug, thiserror::Error, Clone, PartialEq)]
pub enum PlatformError {
    #[error("the app did not answer in time")]
    Timeout,
    #[error("that element is no longer there")]
    Invalid,
    #[error("{0}")]
    Denied(String),
    #[error("{0}")]
    Other(String),
}

pub type Result<T> = std::result::Result<T, PlatformError>;

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum OpenWhat {
    App(String),
    File(String),
    Url(String),
}

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct RunOutput {
    pub code: i32,
    pub stdout: String,
    pub stderr: String,
}

pub trait Platform: Send + Sync {
    fn apps(&self) -> Result<Vec<AppInfo>>;
    fn windows(&self) -> Result<Vec<WindowInfo>>;
    /// The window the user was last using (NSWorkspace activation history), never ours.
    fn last_used_window(&self) -> Option<WindowId>;
    fn own_pid(&self) -> Pid;
    /// The window's tree, stopping at `budget`: `true` when it stopped early (a hung or slow app).
    fn tree(&self, w: WindowId, budget: Duration) -> Result<(RawNode, bool)>;
    /// The element now, or `None` when it is no longer valid.
    fn refresh(&self, h: &Handle) -> Result<Option<RawNode>>;
    fn perform(&self, h: &Handle, a: AxAction) -> Result<()>;
    fn set_value(&self, h: &Handle, v: &str) -> Result<()>;
    fn set_selected_text(&self, h: &Handle, v: &str) -> Result<()>;
    /// The element at a screen point, with its process (AXUIElementCopyElementAtPosition).
    fn element_at(&self, p: (f64, f64)) -> Result<Option<(ProcId, WindowId, RawNode)>>;
    fn menu_bar(&self, proc: &ProcId, budget: Duration) -> Result<RawNode>;
    /// Post an event, tagged as ours; `background_to` posts to that process without bringing it forward.
    fn post(&self, e: Posted, background_to: Option<ProcId>) -> Result<()>;
    fn release_held(&self);
    fn clipboard(&self) -> Clip;
    fn set_clipboard(&self, c: &Clip, transient: bool);
    fn screenshot(&self, target: ShotTarget, max: (u32, u32), mask: &[Rect]) -> Result<Shot>;
    fn secure_input(&self) -> bool;
    fn set_manual_accessibility(&self, proc: &ProcId) -> Result<()>;
    /// Open or switch to an app, open a file or a URL (LaunchServices).
    fn open(&self, what: &OpenWhat) -> Result<()>;
    /// Run a program with a time limit (osascript, shortcuts, the shell).
    fn run(&self, program: &str, args: &[String], timeout: Duration) -> Result<RunOutput>;
    fn now(&self) -> Instant;
}
