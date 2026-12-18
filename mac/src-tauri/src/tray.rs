//! The menu-bar icon and its menu (spec 4.5). The live task and status lines are filled in by `menu_set` (Task 15).

use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::TrayIconBuilder;
use serde::Deserialize;
use tauri::{AppHandle, Emitter};

#[derive(Deserialize)]
pub struct Item {
    pub id: String,
    pub text: String,
    #[serde(default)]
    pub checked: Option<bool>,
    #[serde(default)]
    pub enabled: Option<bool>,
    #[serde(default)]
    pub accel: Option<String>,
    #[serde(default)]
    pub separator: bool,
}

/// Rebuild the menu from the view model (mac/ui/src/ui/model.ts menuModel): the live task, modes and status lines.
#[tauri::command]
pub fn menu_set(app: AppHandle, items: Vec<Item>) -> Result<(), String> {
    use tauri::menu::{CheckMenuItem, IsMenuItem};
    let mut built: Vec<Box<dyn IsMenuItem<tauri::Wry>>> = vec![];
    for i in items {
        if i.separator {
            built.push(Box::new(PredefinedMenuItem::separator(&app).map_err(|e| e.to_string())?));
        } else if let Some(c) = i.checked {
            built.push(Box::new(CheckMenuItem::with_id(&app, &i.id, &i.text, i.enabled.unwrap_or(true), c, i.accel.as_deref()).map_err(|e| e.to_string())?));
        } else {
            built.push(Box::new(MenuItem::with_id(&app, &i.id, &i.text, i.enabled.unwrap_or(true), i.accel.as_deref()).map_err(|e| e.to_string())?));
        }
    }
    let refs: Vec<&dyn IsMenuItem<tauri::Wry>> = built.iter().map(|b| b.as_ref()).collect();
    let menu = Menu::with_items(&app, &refs).map_err(|e| e.to_string())?;
    if let Some(t) = app.tray_by_id("deskauto") {
        t.set_menu(Some(menu)).map_err(|e| e.to_string())?;
    }
    Ok(())
}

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
            "stop" => {
                let _ = app.emit_to("main", "shortcut", "stop");
            }
            other => {
                let _ = app.emit_to("main", "menu", other);
            }
        })
        .build(app)?;
    Ok(())
}
