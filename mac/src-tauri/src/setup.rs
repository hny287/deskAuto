//! Settings › Check my setup (spec 4.8, 4.9): every permission, the model and its key, and the version, each with a Fix.

use crate::state::AppState;
use serde::Serialize;
use tauri::State;

#[derive(Serialize)]
pub struct CheckItem {
    pub id: String,
    pub label: String,
    pub ok: bool,
    pub detail: String,
    /// what Fix does: a System Settings pane, or an action the window performs
    pub fix: Option<String>,
}

fn item(id: &str, label: &str, ok: bool, detail: &str, fix: Option<&str>) -> CheckItem {
    CheckItem { id: id.into(), label: label.into(), ok, detail: detail.into(), fix: fix.map(String::from) }
}

#[tauri::command]
pub fn check_setup(state: State<'_, AppState>) -> Vec<CheckItem> {
    let ax = deskauto_macos::ax::trusted();
    let screen = unsafe { deskauto_macos::ffi::CGPreflightScreenCaptureAccess() };
    let setup: Option<serde_json::Value> = state.store.setting("setup").ok().flatten();
    let provider = setup.as_ref().and_then(|s| s.get("model").or_else(|| s.get("planner"))).and_then(|m| m.get("provider")).and_then(|p| p.as_str()).map(String::from);
    let model_ok = match provider.as_deref() {
        None => false,
        Some("compatible") => true,
        Some(p) => crate::keys::key_get(p).is_some(),
    };
    vec![
        item("accessibility", "Accessibility", ax, if ax { "on" } else { "needed to read buttons and fields, click and type" }, (!ax).then_some("accessibility")),
        item("screen", "Screen Recording", screen, if screen { "on" } else { "needed for a picture when an app has no buttons to read" }, (!screen).then_some("screen")),
        item("model", "AI", model_ok, if provider.is_none() { "choose an AI" } else if model_ok { "key in your Keychain" } else { "add the key" }, (!model_ok).then_some("settings:ai")),
        item("version", &format!("DeskAuto {}", env!("CARGO_PKG_VERSION")), true, "", None),
    ]
}

/// Open the exact System Settings page for a permission.
#[tauri::command]
pub fn open_settings_pane(pane: String) -> Result<(), String> {
    let anchor = match pane.as_str() {
        "accessibility" => "Privacy_Accessibility",
        "screen" => "Privacy_ScreenCapture",
        "microphone" => "Privacy_Microphone",
        "speech" => "Privacy_SpeechRecognition",
        "automation" => "Privacy_Automation",
        "input" => "Privacy_ListenEvent",
        _ => return Err("Unknown pane.".into()),
    };
    std::process::Command::new("/usr/bin/open").arg(format!("x-apple.systempreferences:com.apple.preference.security?{anchor}")).status().map_err(|e| e.to_string())?;
    Ok(())
}
