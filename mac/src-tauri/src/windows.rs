//! DeskAuto's windows (spec 4): the hidden main web view (the agent loop, never closed), the command bar, chat,
//! History, Settings and the welcome window, all translucent; and the overlay (one per display, Task 11).

use tauri::utils::config::BackgroundThrottlingPolicy;
use tauri::window::{Effect, EffectsBuilder};
use tauri::{AppHandle, Manager, WebviewUrl, WebviewWindowBuilder};

pub fn main_view(app: &AppHandle) -> tauri::Result<()> {
    WebviewWindowBuilder::new(app, "main", WebviewUrl::App("main.html".into()))
        .visible(false)
        .background_throttling(BackgroundThrottlingPolicy::Disabled)
        .build()?;
    Ok(())
}

/// (label, width, height, title bar, effect)
fn spec(which: &str) -> Option<(f64, f64, bool, Effect)> {
    Some(match which {
        "bar" => (780.0, 460.0, false, Effect::HudWindow),
        "chat" => (1120.0, 720.0, true, Effect::UnderWindowBackground),
        "history" => (1140.0, 700.0, true, Effect::UnderWindowBackground),
        "settings" => (1100.0, 580.0, true, Effect::UnderWindowBackground),
        "welcome" => (1000.0, 660.0, false, Effect::UnderWindowBackground),
        _ => return None,
    })
}

/// A menu-bar app (no Dock icon) is not made active when its window opens, so the window would not get the keyboard:
/// make DeskAuto the active app (on the main thread, as AppKit requires).
pub fn activate(app: &AppHandle) {
    let _ = app.run_on_main_thread(|| unsafe {
        let cls = objc2::class!(NSApplication);
        let ns: *mut objc2::runtime::AnyObject = objc2::msg_send![cls, sharedApplication];
        if let Some(ns) = ns.as_ref() {
            let _: () = objc2::msg_send![ns, activateIgnoringOtherApps: true];
        }
    });
}

/// Hide a window; when no DeskAuto window is left open, give the keyboard back to the app you were using.
pub fn hide(app: &AppHandle, which: &str) {
    if let Some(w) = app.get_webview_window(which) {
        let _ = w.hide();
    }
    let open = ["chat", "history", "settings", "welcome", "bar"].iter().any(|l| app.get_webview_window(l).is_some_and(|w| w.is_visible().unwrap_or(false)));
    if !open {
        let _ = app.run_on_main_thread(|| unsafe {
            let cls = objc2::class!(NSApplication);
            let ns: *mut objc2::runtime::AnyObject = objc2::msg_send![cls, sharedApplication];
            if let Some(ns) = ns.as_ref() {
                let _: () = objc2::msg_send![ns, hide: std::ptr::null::<objc2::runtime::AnyObject>()];
            }
        });
    }
}

/// Open (or bring forward) a window; "settings#check" opens Settings on its Check tab.
pub fn open(app: &AppHandle, which_tab: &str) {
    let (which, tab) = which_tab.split_once('#').unwrap_or((which_tab, ""));
    activate(app);
    if let Some(w) = app.get_webview_window(which) {
        let _ = w.show();
        let _ = w.set_focus();
        if !tab.is_empty() {
            let _ = tauri::Emitter::emit_to(app, which, "open-tab", tab);
        }
        return;
    }
    let Some((w, h, titled, effect)) = spec(which) else { return };
    let page = if tab.is_empty() { format!("{which}.html") } else { format!("{which}.html#{tab}") };
    let b = WebviewWindowBuilder::new(app, which, WebviewUrl::App(page.into()))
        .inner_size(w, h)
        .center()
        .transparent(true)
        .decorations(titled)
        .title_bar_style(tauri::TitleBarStyle::Overlay)
        .hidden_title(true)
        .resizable(which != "bar" && which != "welcome")
        .always_on_top(which == "bar")
        .skip_taskbar(true)
        .background_throttling(BackgroundThrottlingPolicy::Disabled)
        .effects(EffectsBuilder::new().effect(effect).build());
    if let Ok(win) = b.build() {
        let _ = win.set_focus();
        if which == "bar" {
            let w2 = win.clone();
            win.on_window_event(move |e| {
                if let tauri::WindowEvent::Focused(false) = e {
                    let _ = w2.hide(); // another app took focus: nothing to hand back
                }
            });
        }
    }
}

pub fn overlay_show(app: &AppHandle) {
    crate::overlay::show(app);
}

pub fn overlay_hide(app: &AppHandle) {
    crate::overlay::hide(app);
}
