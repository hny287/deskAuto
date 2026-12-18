//! The guard (spec 10): enforced in Rust on every tool call, whatever the loop asks. Modes, our own process,
//! blocked apps, Drive-only actions, the scripts/shell/files tier for remote and AI-app tasks, and the wrong-window
//! check for every pointer action in every mode.

use crate::platform::{AppInfo, Platform, WindowId, WindowInfo};
use crate::rules::parse_keys;
use crate::tools::{ToolCall, ACTING, TIER3};
use serde::{Deserialize, Serialize};
use std::collections::HashSet;

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Mode {
    /// Do it (default): inside apps, without moving the pointer or bringing them forward.
    #[default]
    Background,
    /// Moves the real pointer and brings apps forward.
    Drive,
    /// Show me: marks and explains, never acts.
    Guide,
    /// Ask before each step.
    ConfirmEach,
}

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
pub struct RunCtx {
    pub mode: Mode,
    /// Nobody at the Mac (no local input for a while).
    pub unattended: bool,
    /// Started from the phone or the dashboard.
    pub remote: bool,
    /// Started by an AI app over MCP.
    pub mcp: bool,
    /// Scripts, shell and files allowed for remote and AI-app tasks.
    pub allow_scripts: bool,
    pub target_window: WindowId,
}

/// Apps DeskAuto never reads, captures or acts on (spec 9.1): password managers, Keychain Access and the Privacy
/// settings, plus the user's own list.
#[derive(Clone, Debug)]
pub struct BlockedApps {
    pub bundles: HashSet<String>,
}

pub const ALWAYS_BLOCKED: &[&str] = &[
    "com.apple.keychainaccess",
    "com.apple.Passwords",
    "com.1password.1password",
    "com.agilebits.onepassword7",
    "com.bitwarden.desktop",
    "com.lastpass.LastPass",
    "com.dashlane.dashlanephonefinal",
    "org.keepassxc.keepassxc",
];

impl Default for BlockedApps {
    fn default() -> Self {
        BlockedApps { bundles: ALWAYS_BLOCKED.iter().map(|s| s.to_string()).collect() }
    }
}

impl BlockedApps {
    pub fn with(extra: &[&str]) -> Self {
        let mut b = Self::default();
        b.bundles.extend(extra.iter().map(|s| s.to_string()));
        b
    }
    pub fn blocks(&self, bundle: &str, window_title: &str) -> bool {
        self.bundles.contains(bundle) || (bundle == "com.apple.systempreferences" && window_title.contains("Privacy"))
    }
}

/// Shortcuts that act on the whole system: Drive only (spec 5).
const SYSTEM_SHORTCUTS: &[&str] = &["cmd+space", "cmd+tab", "cmd+shift+tab", "cmd+shift+3", "cmd+shift+4", "cmd+shift+5", "ctrl+up", "ctrl+down", "ctrl+left", "ctrl+right", "cmd+alt+d", "cmd+h", "cmd+alt+h", "cmd+m"];

pub fn is_system_shortcut(keys: &str) -> bool {
    let k = parse_keys(keys);
    SYSTEM_SHORTCUTS.iter().any(|s| parse_keys(s) == k)
}

fn target(p: &dyn Platform, ctx: &RunCtx, call: &ToolCall) -> Result<(WindowInfo, Option<AppInfo>), String> {
    let ws = p.windows().map_err(|e| e.to_string())?;
    // the window the call actually uses: its `window` argument, else the one DeskAuto is working in
    let id = call.args.get("window").and_then(|w| w.as_u64()).map(|w| WindowId(w as u32)).unwrap_or(ctx.target_window);
    let w = ws.into_iter().find(|w| w.id == id).ok_or("the window DeskAuto was working in is gone")?;
    let app = p.apps().map_err(|e| e.to_string())?.into_iter().find(|a| a.proc.pid == w.proc.pid);
    Ok((w, app))
}

pub fn guard(p: &dyn Platform, ctx: &RunCtx, call: &ToolCall, blocked: &BlockedApps) -> Result<(), String> {
    let name = call.name.as_str();
    let acting = ACTING.contains(&name);
    if ctx.mode == Mode::Guide && acting {
        return Err("Show me only points and marks; nothing is clicked. Switch to Do it to act.".into());
    }
    if TIER3.contains(&name) && (ctx.remote || ctx.mcp) && !ctx.allow_scripts {
        return Err("Scripts, the shell and files are off for tasks started from your phone or an AI app. Turn them on in Settings › Approvals.".into());
    }
    if name == "mac_drag" && ctx.mode != Mode::Drive {
        return Err("Dragging moves your pointer: it needs Drive (DeskAuto will ask to take over).".into());
    }
    if name == "mac_keys" {
        if let Some(k) = call.args.get("keys").and_then(|k| k.as_str()) {
            if is_system_shortcut(k) && ctx.mode != Mode::Drive {
                return Err(format!("{k} acts on the whole Mac: it needs Drive."));
            }
        }
    }
    if matches!(name, "mac_apps" | "mac_clear" | "mac_open") {
        return Ok(());
    }
    let (w, app) = target(p, ctx, call)?;
    if w.proc.pid == p.own_pid() {
        return Err("DeskAuto never reads or acts on its own windows.".into());
    }
    if let Some(a) = app {
        if blocked.blocks(&a.bundle, &w.title) {
            return Err(format!("{} is blocked for DeskAuto (Settings › Approvals › Never touch).", a.name));
        }
    }
    Ok(())
}

/// Every pointer action, in every mode: the point must be on the target window (spec 9.3).
pub fn point_in_target(p: &dyn Platform, ctx: &RunCtx, pt: (f64, f64)) -> Result<(), String> {
    match p.element_at(pt).map_err(|e| e.to_string())? {
        Some((proc, w, _)) if w == ctx.target_window && proc.pid != p.own_pid() => Ok(()),
        Some((proc, _, _)) if proc.pid == p.own_pid() => Err("That point is on DeskAuto's own window.".into()),
        Some(_) => Err("That point is on another window, covering the target: bring the right window forward first.".into()),
        None => Err("Nothing is at that point.".into()),
    }
}
