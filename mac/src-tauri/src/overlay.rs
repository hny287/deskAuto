//! The overlay (spec 4.2, 4.3, 6.4): while a task runs, one transparent, click-through panel per display carries the
//! glow, the pointer, the spotlight ring and Show-me marks; a small progress card sits at the bottom centre
//! (draggable, remembered); the countdown HUD appears beside the target. All of them float above full-screen apps on
//! every Space, never take focus from the user's app, and are left out of every screenshot (sharingType none).

use deskauto_core::tools::OverlayEvent;
use serde_json::json;
use tauri::{AppHandle, Emitter, EventTarget, Manager, WebviewUrl, WebviewWindow, WebviewWindowBuilder};

const CARD: (f64, f64) = (560.0, 64.0);
const HUD: (f64, f64) = (330.0, 150.0);

/// NSScreenSaverWindowLevel, so the overlay is above full-screen apps; on every Space; not in ⌘` cycling.
fn float_above_everything(w: &WebviewWindow) {
    if let Ok(ns) = w.ns_window() {
        unsafe {
            let obj: &objc2::runtime::AnyObject = &*(ns as *mut objc2::runtime::AnyObject);
            let _: () = objc2::msg_send![obj, setLevel: 1000isize];
            // canJoinAllSpaces | stationary | ignoresCycle | fullScreenAuxiliary
            let _: () = objc2::msg_send![obj, setCollectionBehavior: (1usize << 0) | (1 << 4) | (1 << 6) | (1 << 8)];
            let _: () = objc2::msg_send![obj, setHidesOnDeactivate: false];
        }
    }
}

fn panel(app: &AppHandle, label: &str, kind: &str, pos: (f64, f64), size: (f64, f64), click_through: bool) -> Option<WebviewWindow> {
    if let Some(w) = app.get_webview_window(label) {
        return Some(w);
    }
    let url = format!("overlay.html?kind={kind}&x={}&y={}", pos.0, pos.1);
    let w = WebviewWindowBuilder::new(app, label, WebviewUrl::App(url.into()))
        .position(pos.0, pos.1)
        .inner_size(size.0, size.1)
        .transparent(true)
        .decorations(false)
        .shadow(false)
        .resizable(false)
        .focused(false)
        .focusable(kind == "hud")
        .always_on_top(true)
        .visible_on_all_workspaces(true)
        .skip_taskbar(true)
        .content_protected(true)
        .background_throttling(tauri::utils::config::BackgroundThrottlingPolicy::Disabled)
        .visible(false)
        .build()
        .ok()?;
    let _ = w.set_ignore_cursor_events(click_through);
    float_above_everything(&w);
    Some(w)
}

fn card_position(app: &AppHandle) -> (f64, f64) {
    let saved: Option<(f64, f64)> = app.state::<crate::state::AppState>().store.setting("card_pos").ok().flatten();
    if let Some(p) = saved {
        return p;
    }
    let m = app.primary_monitor().ok().flatten();
    let (w, h, x, y) = m.map(|m| {
        let s = m.scale_factor();
        (m.size().width as f64 / s, m.size().height as f64 / s, m.position().x as f64 / s, m.position().y as f64 / s)
    }).unwrap_or((1440.0, 900.0, 0.0, 0.0));
    (x + (w - CARD.0) / 2.0, y + h - CARD.1 - 36.0)
}

/// Show the overlay for a run: a full-screen panel per display, and the card.
pub fn show(app: &AppHandle) {
    for (i, m) in app.available_monitors().unwrap_or_default().iter().enumerate() {
        let s = m.scale_factor();
        let pos = (m.position().x as f64 / s, m.position().y as f64 / s);
        let size = (m.size().width as f64 / s, m.size().height as f64 / s);
        if let Some(w) = panel(app, &format!("overlay-{i}"), "full", pos, size, true) {
            let _ = w.show();
        }
    }
    if let Some(card) = panel(app, "overlay-card", "card", card_position(app), CARD, false) {
        let a = app.clone();
        card.on_window_event(move |e| {
            if let tauri::WindowEvent::Moved(p) = e {
                let s = a.get_webview_window("overlay-card").and_then(|w| w.scale_factor().ok()).unwrap_or(2.0);
                let _ = a.state::<crate::state::AppState>().store.set_setting("card_pos", &(p.x as f64 / s, p.y as f64 / s));
            }
        });
        let _ = card.show();
    }
}

/// Close every overlay panel when the run ends (they are made again for the next run).
pub fn hide(app: &AppHandle) {
    for (label, w) in app.webview_windows() {
        if label.starts_with("overlay") {
            let _ = w.close();
        }
    }
}

/// Send an event to every overlay panel; the countdown HUD is placed beside its target first.
pub fn emit(app: &AppHandle, e: &OverlayEvent) {
    match e {
        OverlayEvent::Countdown { at, .. } => {
            let pos = (at.x + at.w + 12.0, (at.y + at.h / 2.0 - HUD.1 / 2.0).max(30.0));
            if let Some(h) = panel(app, "overlay-hud", "hud", pos, HUD, false) {
                let _ = h.set_position(tauri::LogicalPosition::new(pos.0, pos.1));
                let _ = h.show();
                let _ = h.set_focus(); // so esc and return answer it
            }
        }
        OverlayEvent::Clear | OverlayEvent::Hide => {
            if let Some(h) = app.get_webview_window("overlay-hud") {
                let _ = h.hide();
            }
        }
        _ => {}
    }
    let _ = app.emit_filter("overlay", json!(e), |t| matches!(t, EventTarget::WebviewWindow { label } if label.starts_with("overlay")));
}
