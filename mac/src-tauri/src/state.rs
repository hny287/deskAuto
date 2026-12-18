//! What the app holds while it runs: the Mac (platform), the store, the runs in progress, open fetches.

use deskauto_core::guard::{BlockedApps, Mode, RunCtx};
use deskauto_core::input::InputGuard;
use deskauto_core::store::Store;
use deskauto_core::tools::Session;
use deskauto_macos::MacPlatform;
use std::collections::HashMap;
use std::sync::{Arc, Mutex};

pub struct Run {
    pub session: Session,
    /// The person's input, the pause flag and the stop flag live outside the session's lock: the input tap, Stop and
    /// approvals never wait for a tool that is running.
    pub input: Arc<Mutex<InputGuard>>,
    pub paused: Arc<std::sync::atomic::AtomicBool>,
    pub reread: Arc<std::sync::atomic::AtomicBool>,
    pub tap: Option<deskauto_macos::tap::TapHandle>,
    pub activity: Option<crate::activity::Activity>,
}

pub struct AppState {
    pub platform: Arc<MacPlatform>,
    pub store: Arc<Store>,
    pub runs: Mutex<HashMap<String, Arc<Mutex<Run>>>>,
    /// Each run's stop flag, reachable without the run's lock (Stop while a tool is running).
    pub stops: Mutex<HashMap<String, Arc<std::sync::atomic::AtomicBool>>>,
    pub fetches: Arc<Mutex<HashMap<u64, tokio::sync::oneshot::Sender<()>>>>,
    pub next_fetch: Mutex<u64>,
    pub http: reqwest::Client,
}

impl AppState {
    pub fn run(&self, id: &str) -> Result<Arc<Mutex<Run>>, String> {
        self.runs.lock().unwrap().get(id).cloned().ok_or_else(|| "That task is not running.".to_string())
    }
}

pub fn mode_of(m: &str, drive_default: bool) -> Mode {
    match m {
        "show" => Mode::Guide,
        "confirm" => Mode::ConfirmEach,
        _ if drive_default => Mode::Drive,
        _ => Mode::Background,
    }
}

pub fn ctx(mode: Mode, source: &str, target: deskauto_core::platform::WindowId, allow_scripts: bool) -> RunCtx {
    RunCtx { mode, unattended: source != "local", remote: source == "phone", mcp: source == "mcp", allow_scripts, target_window: target }
}

pub fn blocked(store: &Store) -> BlockedApps {
    let extra: Vec<String> = store.setting("blocked_apps").ok().flatten().unwrap_or_default();
    BlockedApps::with(&extra.iter().map(|s| s.as_str()).collect::<Vec<_>>())
}
