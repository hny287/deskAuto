//! Diagnostics: errors from every window and from the core, kept in memory (last 200) and in the activity log, and a
//! report the person can copy and send (Settings › Check › Copy diagnostics). Never keys or typed text.

use crate::state::AppState;
use deskauto_core::platform::Platform;
use serde_json::{json, Value};
use std::collections::VecDeque;
use std::sync::Mutex;
use tauri::{AppHandle, Emitter, Manager, State};

#[derive(Default)]
pub struct Diag(Mutex<VecDeque<Value>>);

pub fn record(app: &AppHandle, source: &str, message: &str) {
    let line = json!({"at": deskauto_core::store::iso(deskauto_core::store::now_ms()), "source": source, "message": message.chars().take(2000).collect::<String>()});
    {
        let diag = app.state::<Diag>();
        let mut q = diag.0.lock().unwrap();
        q.push_back(line.clone());
        while q.len() > 200 {
            q.pop_front();
        }
    }
    let _ = app.state::<AppState>().store.log(&format!("error [{source}] {message}"));
    let _ = app.emit("diag", &line);
}

#[tauri::command]
pub fn diag_log(app: AppHandle, window: tauri::Window, message: String) {
    record(&app, window.label(), &message);
}

#[tauri::command]
pub async fn diag_report(app: AppHandle, state: State<'_, AppState>) -> Result<Value, String> {
    let setup: Option<Value> = state.store.setting("setup").ok().flatten();
    let provider = setup.as_ref().and_then(|s| s.get("model").or_else(|| s.get("planner"))).and_then(|m| m.get("provider")).and_then(|p| p.as_str()).map(String::from);
    let keys: Vec<(String, bool)> = ["anthropic", "openai", "google", "jev", "deepgram", "deskauto-link"].iter().map(|p| (p.to_string(), crate::keys::key_get(p).is_some())).collect();
    let shortcuts: Option<Value> = state.store.setting("shortcuts").ok().flatten();
    let diag = app.state::<Diag>();
    let errors: Vec<Value> = diag.0.lock().unwrap().iter().cloned().collect();
    let macos = std::process::Command::new("/usr/bin/sw_vers").arg("-productVersion").output().map(|o| String::from_utf8_lossy(&o.stdout).trim().to_string()).unwrap_or_default();
    Ok(json!({
        "app": env!("CARGO_PKG_VERSION"),
        "macos": macos,
        "accessibility": deskauto_macos::ax::trusted(),
        "screen_recording": unsafe { deskauto_macos::ffi::CGPreflightScreenCaptureAccess() },
        "front_window": state.platform.last_used_window().map(|w| w.0),
        "setup": setup,
        "provider_key_present": provider.as_deref().map(|p| p == "compatible" || crate::keys::key_get(p).is_some()),
        "keys_present": keys,
        "imported_models": state.store.setting::<Value>("imported_models").ok().flatten().map(|v| v.as_array().map(|a| a.len()).unwrap_or(0)),
        "link": crate::link::link_status(app.clone(), state.clone()),
        "shortcuts": shortcuts,
        "errors": errors,
    }))
}
