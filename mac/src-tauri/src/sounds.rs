//! DeskAuto's own sounds (spec 4.7): built into the app, played with macOS's afplay at the Settings volume, and only
//! when macOS's interface sounds are on and the user has not muted them.

use crate::state::AppState;
use deskauto_core::voice::sound_allowed;
use tauri::{Manager, State};

const FILES: &[(&str, &[u8])] = &[
    ("listen", include_bytes!("../sounds/listen.wav")),
    ("step", include_bytes!("../sounds/step.wav")),
    ("countdown", include_bytes!("../sounds/countdown.wav")),
    ("done", include_bytes!("../sounds/done.wav")),
    ("needs", include_bytes!("../sounds/needs.wav")),
    ("error", include_bytes!("../sounds/error.wav")),
];

fn ui_sounds_on() -> bool {
    std::process::Command::new("/usr/bin/defaults")
        .args(["read", "-g", "com.apple.sound.uiaudio.enabled"])
        .output()
        .map(|o| String::from_utf8_lossy(&o.stdout).trim() != "0")
        .unwrap_or(true)
}

pub fn play(app: &tauri::AppHandle, name: &str) {
    let state = app.state::<AppState>();
    let muted: bool = state.store.setting("sounds_muted").ok().flatten().unwrap_or(false);
    if !sound_allowed(name, ui_sounds_on(), false, muted) {
        return;
    }
    let Some((_, bytes)) = FILES.iter().find(|(n, _)| *n == name) else { return };
    let Ok(dir) = app.path().app_cache_dir() else { return };
    let file = dir.join(format!("sound-{name}.wav"));
    if !file.exists() {
        let _ = std::fs::create_dir_all(&dir);
        let _ = std::fs::write(&file, bytes);
    }
    let volume: f64 = state.store.setting("sounds_volume").ok().flatten().unwrap_or(60.0);
    let _ = std::process::Command::new("/usr/bin/afplay").args(["-v", &format!("{:.2}", (volume / 100.0).clamp(0.0, 1.0))]).arg(&file).spawn();
}

#[tauri::command]
pub fn sound_play(app: tauri::AppHandle, _state: State<'_, AppState>, name: String) {
    play(&app, &name);
}
