// DeskAuto for Mac: the app (commands, windows, overlay, hotkeys, Keychain, provider fetch, voice, link, MCP).
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    tauri::Builder::default()
        .setup(|app| {
            #[cfg(target_os = "macos")]
            app.set_activation_policy(tauri::ActivationPolicy::Accessory); // no Dock icon by default
            let _ = app;
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("DeskAuto could not start");
}
