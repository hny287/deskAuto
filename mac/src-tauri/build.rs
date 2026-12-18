// Every app command becomes a permission (allow-<command>); capabilities/ grant them per window, so only the chat
// window and the overlay can answer an approval, never the main web view that runs the agent loop.
fn main() {
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(tauri_build::AppManifest::new().commands(deskauto_core::keys::COMMANDS))).expect("tauri build");
}
