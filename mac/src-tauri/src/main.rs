// DeskAuto for Mac: the app (commands, windows, overlay, hotkeys, Keychain, provider fetch, voice, link, MCP).
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod activity;
mod b64;
mod commands;
mod diag;
mod hotkeys;
mod keys;
mod link;
mod mcp;
mod overlay;
mod setup;
mod sounds;
mod state;
mod tray;
mod tunnel;
mod updater;
mod voice;
mod windows;

use state::AppState;
use std::collections::HashMap;
use std::sync::{Arc, Mutex};
use tauri::Manager;

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .setup(|app| {
            app.set_activation_policy(tauri::ActivationPolicy::Accessory); // no Dock icon by default
            let dir = app.path().app_data_dir()?;
            let store = deskauto_core::store::Store::open(&dir).map_err(|e| format!("DeskAuto could not open its data in {}: {e}", dir.display()))?;
            let _ = store.prune(deskauto_core::store::now_ms());
            app.manage(AppState {
                platform: Arc::new(deskauto_macos::MacPlatform::new()),
                store: Arc::new(store),
                runs: Mutex::new(HashMap::new()),
                stops: Mutex::new(HashMap::new()),
                fetches: Arc::new(Mutex::new(HashMap::new())),
                next_fetch: Mutex::new(0),
                http: reqwest::Client::builder().redirect(reqwest::redirect::Policy::none()).user_agent(concat!("DeskAuto-Mac/", env!("CARGO_PKG_VERSION"))).build()?,
            });
            app.manage(diag::Diag::default());
            app.manage(link::Link::default());
            app.manage(mcp::Mcp::default());
            app.manage(tunnel::Tunnel::default());
            windows::main_view(app.handle())?;
            link::start(app.handle());
            updater::watch(app.handle());
            if app.state::<AppState>().store.setting::<bool>("mcp_on").ok().flatten().unwrap_or(false) {
                let _ = mcp::start(app.handle());
            }
            tray::build(app.handle())?;
            hotkeys::register(app.handle());
            let welcomed: bool = app.state::<AppState>().store.setting("welcomed").ok().flatten().unwrap_or(false);
            if !welcomed {
                windows::open(app.handle(), "welcome");
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::tool,
            commands::tool_specs,
            commands::run_begin,
            commands::run_end,
            commands::run_input,
            commands::run_stop,
            commands::step_save,
            commands::wait_ms,
            commands::approval_wait,
            commands::approval_answer,
            commands::session_list,
            commands::session_get,
            commands::session_delete,
            commands::picture,
            commands::notes_get,
            commands::notes_set,
            commands::memory_search,
            commands::cache_find,
            commands::cache_learn,
            commands::cache_clear,
            commands::cache_stats,
            commands::setting_get,
            commands::setting_set,
            commands::window_open,
            commands::window_hide,
            commands::overlay,
            commands::set_manual_accessibility,
            keys::key_set,
            keys::key_has,
            keys::key_delete,
            keys::provider_fetch,
            keys::provider_abort,
            sounds::sound_play,
            setup::check_setup,
            setup::open_settings_pane,
            tray::menu_set,
            hotkeys::hotkeys_pause,
            diag::diag_log,
            diag::diag_report,
            link::link_connect,
            link::link_status,
            link::link_import,
            link::link_unlink,
            mcp::mcp_status,
            mcp::mcp_set,
            mcp::mcp_token_new,
            mcp::mcp_token_revoke,
            updater::update_check,
            updater::update_install,
            updater::update_open_page,
            voice::voice_start,
            voice::voice_stop,
        ])
        .run(tauri::generate_context!())
        .expect("DeskAuto could not start");
}
