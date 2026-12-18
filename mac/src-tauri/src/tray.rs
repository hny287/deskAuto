//! The menu-bar icon and its menu (spec 4.5). The live task and status lines are filled in by `menu_set` (Task 15).

use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::TrayIconBuilder;
use tauri::{AppHandle, Emitter};

pub fn build(app: &AppHandle) -> tauri::Result<()> {
    let ask = MenuItem::with_id(app, "ask", "Ask DeskAuto…", true, Some("Alt+Space"))?;
    let chat = MenuItem::with_id(app, "chat", "Open chat", true, Some("Alt+D"))?;
    let history = MenuItem::with_id(app, "history", "History", true, Some("Shift+Cmd+H"))?;
    let pause = MenuItem::with_id(app, "pause_hour", "Pause DeskAuto for 1 hour", true, None::<&str>)?;
    let settings = MenuItem::with_id(app, "settings", "Settings…", true, Some("Cmd+,"))?;
    let quit = MenuItem::with_id(app, "quit", "Quit DeskAuto", true, Some("Cmd+Q"))?;
    let sep = || PredefinedMenuItem::separator(app);
    let menu = Menu::with_items(app, &[&ask, &chat, &history, &sep()?, &pause, &settings, &quit])?;
    TrayIconBuilder::with_id("deskauto")
        .icon_templated(tauri::image::Image::from_bytes(include_bytes!("../icons/tray@2x.png"))?)
        .menu(&menu)
        .show_menu_on_left_click(true)
        .on_menu_event(|app, e| match e.id().as_ref() {
            "ask" => crate::windows::open(app, "bar"),
            "chat" => crate::windows::open(app, "chat"),
            "history" => crate::windows::open(app, "history"),
            "settings" => crate::windows::open(app, "settings"),
            "quit" => app.exit(0),
            other => {
                let _ = app.emit_to("main", "menu", other);
            }
        })
        .build(app)?;
    Ok(())
}
