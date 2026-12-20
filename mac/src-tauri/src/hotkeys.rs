//! Global shortcuts (spec 4.6), all customizable in Settings › Shortcuts. Hold ⌥Space to talk (press starts
//! listening, release sends), ⌥⌘Space to type, and the rest open windows or tell the loop.

use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut, ShortcutState};

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Shortcuts(pub BTreeMap<String, String>);

impl Default for Shortcuts {
    fn default() -> Self {
        Shortcuts(
            [
                ("talk", "Alt+Space"),
                ("type", "Alt+Super+Space"),
                ("stop", "Control+Alt+Super+Period"),
                ("pause", "Control+Alt+KeyP"),
                ("show_me", "Alt+KeyS"),
                ("chat", "Alt+KeyD"),
                ("history", "Shift+Super+KeyH"),
            ]
            .into_iter()
            .map(|(a, k)| (a.to_string(), k.to_string()))
            .collect(),
        )
    }
}

/// Shortcuts DeskAuto refuses to take (macOS's own).
pub const RESERVED: &[&str] = &["Control+Space", "Super+Space", "Super+Tab", "Super+KeyQ", "Control+Super+KeyQ", "Shift+Super+KeyQ"];

/// (Re)register every shortcut from settings; ones another app holds are reported to Settings.
pub fn register(app: &AppHandle) {
    let gs = app.global_shortcut();
    let _ = gs.unregister_all();
    let saved: Shortcuts = app.state::<crate::state::AppState>().store.setting("shortcuts").ok().flatten().unwrap_or_default();
    let mut clashes = vec![];
    let mut active = vec![];
    for (action, keys) in saved.0 {
        if RESERVED.contains(&keys.as_str()) {
            clashes.push(serde_json::json!({"action": action, "keys": keys, "why": "macOS uses it"}));
            continue;
        }
        let Ok(sc) = keys.parse::<Shortcut>() else {
            clashes.push(serde_json::json!({"action": action, "keys": keys, "why": "not a shortcut"}));
            continue;
        };
        let a = action.clone();
        let res = gs.on_shortcut(sc, move |app, _sc, ev| {
            let pressed = ev.state() == ShortcutState::Pressed;
            match (a.as_str(), pressed) {
                ("talk", true) => {
                    crate::windows::open(app, "bar");
                    let _ = app.emit_to("main", "talk", serde_json::json!({"down": true}));
                    let _ = app.emit_to("bar", "talk", serde_json::json!({"down": true}));
                }
                ("talk", false) => {
                    let _ = app.emit_to("main", "talk", serde_json::json!({"down": false}));
                    let _ = app.emit_to("bar", "talk", serde_json::json!({"down": false}));
                }
                ("type", true) => crate::windows::open(app, "bar"),
                ("chat", true) => crate::windows::open(app, "chat"),
                ("history", true) => crate::windows::open(app, "history"),
                (other, true) => {
                    let _ = app.emit_to("main", "shortcut", other);
                }
                _ => {}
            }
        });
        match res {
            Ok(()) => active.push(serde_json::json!({"action": action, "keys": keys})),
            Err(e) => clashes.push(serde_json::json!({"action": action, "keys": keys, "why": format!("macOS refused it ({e}): another app may use it")})),
        }
    }
    for c in &clashes {
        crate::diag::record(app, "shortcuts", &c.to_string());
    }
    let _ = app.emit("shortcut-clashes", clashes);
    let _ = app.emit("shortcuts-active", active);
}

/// While Settings records a new shortcut, DeskAuto's own shortcuts are off, so the keys reach the recorder.
#[tauri::command]
pub fn hotkeys_pause(app: AppHandle, paused: bool) {
    if paused {
        let _ = app.global_shortcut().unregister_all();
    } else {
        register(&app);
    }
}
