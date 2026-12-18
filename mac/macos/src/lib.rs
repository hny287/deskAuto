//! The macOS side of the seam: `MacPlatform` implements `deskauto_core::platform::Platform` with AXUIElement,
//! CGWindowList, CGEvent and ScreenCaptureKit. Everything is `cfg(target_os = "macos")`; on other systems the crate is
//! empty so the workspace still builds (CI builds it for real on macOS runners).
#![cfg(target_os = "macos")]

pub mod ax;
pub mod capture;
pub mod clipboard;
pub mod ffi;
pub mod input;
pub mod layout;
pub mod tap;
pub mod windows;

use deskauto_core::platform::*;
use std::time::{Duration, Instant};

/// Bundles that need `AXManualAccessibility` before their tree fills in (Chromium and Electron, spec 9.4).
pub const MANUAL_AX: [&str; 7] = [
    "com.google.Chrome",
    "com.microsoft.edgemac",
    "com.brave.Browser",
    "com.tinyspeck.slackmacgap",
    "com.microsoft.VSCode",
    "com.hnc.Discord",
    "com.electron.",
];

pub struct MacPlatform {
    pub ax: ax::Ax,
    pub poster: input::Poster,
    own: Pid,
}

impl MacPlatform {
    pub fn new() -> Self {
        MacPlatform { ax: ax::Ax::new(), poster: input::Poster::new(), own: std::process::id() as Pid }
    }
    fn pid_of(&self, w: WindowId) -> Result<Pid> {
        windows::cg_windows().into_iter().find(|c| c.id == w.0).map(|c| c.pid).ok_or(PlatformError::Invalid)
    }
}

impl Default for MacPlatform {
    fn default() -> Self {
        Self::new()
    }
}

impl Platform for MacPlatform {
    fn apps(&self) -> Result<Vec<AppInfo>> {
        Ok(windows::running_apps()
            .into_iter()
            .filter(|a| a.pid != self.own)
            .map(|a| AppInfo { proc: ProcId { pid: a.pid, started: a.started }, bundle: a.bundle, name: a.name, version: a.version, front: a.active })
            .collect())
    }

    fn windows(&self) -> Result<Vec<WindowInfo>> {
        Ok(windows::cg_windows()
            .into_iter()
            .filter(|c| c.layer == 0 && c.pid != self.own)
            .map(|c| WindowInfo { id: WindowId(c.id), proc: ProcId { pid: c.pid, started: windows::started(c.pid) }, title: c.title, frame: c.frame, minimized: false, on_screen: c.on_screen })
            .collect())
    }

    /// The front-most normal window that is not ours: our own windows never count (spec 9.1).
    fn last_used_window(&self) -> Option<WindowId> {
        windows::cg_windows().into_iter().find(|c| c.layer == 0 && c.pid != self.own && c.frame.w > 1.0).map(|c| WindowId(c.id))
    }

    fn own_pid(&self) -> Pid {
        self.own
    }

    fn tree(&self, w: WindowId, budget: Duration) -> Result<(RawNode, bool)> {
        let pid = self.pid_of(w)?;
        if pid == self.own {
            return Err(PlatformError::Denied("DeskAuto does not read its own windows".into()));
        }
        self.ax.tree(pid, w, budget)
    }

    fn refresh(&self, h: &Handle) -> Result<Option<RawNode>> {
        self.ax.refresh(h)
    }

    fn perform(&self, h: &Handle, a: AxAction) -> Result<()> {
        self.ax.perform(h, a)
    }

    fn set_value(&self, h: &Handle, v: &str) -> Result<()> {
        self.ax.set(h, "AXValue", &core_foundation::string::CFString::new(v).as_CFType())
    }

    fn set_selected_text(&self, h: &Handle, v: &str) -> Result<()> {
        self.ax.set(h, "AXSelectedText", &core_foundation::string::CFString::new(v).as_CFType())
    }

    fn element_at(&self, p: (f64, f64)) -> Result<Option<(ProcId, WindowId, RawNode)>> {
        Ok(self.ax.at(p)?.and_then(|(pid, win, n)| win.map(|w| (ProcId { pid, started: windows::started(pid) }, WindowId(w), n))))
    }

    fn menu_bar(&self, proc: &ProcId, budget: Duration) -> Result<RawNode> {
        self.ax.menu_bar(proc.pid, budget)
    }

    fn post(&self, e: Posted, background_to: Option<ProcId>) -> Result<()> {
        let window = match &e {
            Posted::Mouse { window, .. } | Posted::Key { window, .. } => *window,
            _ => None,
        };
        let bg = match background_to {
            Some(p) => {
                let w = window.or_else(|| windows::cg_windows().into_iter().find(|c| c.pid == p.pid && c.layer == 0).map(|c| WindowId(c.id)));
                Some((p, w.ok_or(PlatformError::Invalid)?))
            }
            None => None,
        };
        self.poster.post(&e, bg);
        Ok(())
    }

    fn release_held(&self) {
        self.poster.release_held();
    }

    fn clipboard(&self) -> Clip {
        clipboard::read()
    }

    fn set_clipboard(&self, c: &Clip, transient: bool) {
        clipboard::write(c, transient)
    }

    fn screenshot(&self, target: ShotTarget, max: (u32, u32), mask: &[Rect]) -> Result<Shot> {
        let frame = match target {
            ShotTarget::Window(w) | ShotTarget::Region(w, _) => {
                let c = windows::cg_windows().into_iter().find(|c| c.id == w.0).ok_or(PlatformError::Invalid)?;
                if c.pid == self.own {
                    return Err(PlatformError::Denied("DeskAuto does not capture its own windows".into()));
                }
                Some(c.frame)
            }
            ShotTarget::Display(_) => None,
        };
        capture::screenshot(target, frame, max, mask)
    }

    fn secure_input(&self) -> bool {
        unsafe { ffi::IsSecureEventInputEnabled() != 0 }
    }

    fn set_manual_accessibility(&self, proc: &ProcId) -> Result<()> {
        self.ax.set_app_bool(proc.pid, "AXManualAccessibility", true)
    }

    fn open(&self, what: &OpenWhat) -> Result<()> {
        let mut c = std::process::Command::new("/usr/bin/open");
        match what {
            OpenWhat::App(a) => c.args(["-a", a]),
            OpenWhat::File(f) => c.arg(f),
            OpenWhat::Url(u) => c.arg(u),
        };
        let out = c.output().map_err(|e| PlatformError::Other(e.to_string()))?;
        if out.status.success() {
            Ok(())
        } else {
            Err(PlatformError::Other(String::from_utf8_lossy(&out.stderr).trim().to_string()))
        }
    }

    fn run(&self, program: &str, args: &[String], timeout: Duration) -> Result<RunOutput> {
        run_with_timeout(program, args, timeout)
    }

    fn now(&self) -> Instant {
        Instant::now()
    }
}

use core_foundation::base::TCFType;

/// Run a program, killing it at the time limit; output capped at 64 KB each.
pub fn run_with_timeout(program: &str, args: &[String], timeout: Duration) -> Result<RunOutput> {
    use std::io::Read;
    let mut child = std::process::Command::new(program)
        .args(args)
        .stdin(std::process::Stdio::null())
        .stdout(std::process::Stdio::piped())
        .stderr(std::process::Stdio::piped())
        .spawn()
        .map_err(|e| PlatformError::Other(e.to_string()))?;
    let t0 = Instant::now();
    loop {
        match child.try_wait().map_err(|e| PlatformError::Other(e.to_string()))? {
            Some(status) => {
                let mut out = String::new();
                let mut err = String::new();
                if let Some(mut o) = child.stdout.take() {
                    let _ = o.by_ref().take(65536).read_to_string(&mut out);
                }
                if let Some(mut e) = child.stderr.take() {
                    let _ = e.by_ref().take(65536).read_to_string(&mut err);
                }
                return Ok(RunOutput { code: status.code().unwrap_or(-1), stdout: out, stderr: err });
            }
            None if t0.elapsed() >= timeout => {
                let _ = child.kill();
                return Err(PlatformError::Timeout);
            }
            None => std::thread::sleep(Duration::from_millis(20)),
        }
    }
}
