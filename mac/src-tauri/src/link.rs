//! The optional link to a DeskAuto server (spec 13): a WebSocket to <server>/mac/connect with an API key from the
//! Keychain. Session events go up one way (queued in the store, so nothing is lost offline); tasks started from the
//! phone or dashboard come down (refused with the reason when the Mac is locked, asleep or busy); approvals for
//! unattended tasks go to the phone and the answers come back; "Import configuration" applies models and notes.

use crate::state::AppState;
use deskauto_core::approvals::Source;
use deskauto_core::link::{apply_import, remote_allowed, MacState};
use futures_util::{SinkExt, StreamExt};
use serde_json::{json, Value};
use std::sync::Mutex;
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager, State};
use tokio::sync::{mpsc, oneshot};
use tokio_tungstenite::tungstenite::Message;

const KEY: &str = "deskauto-link";

#[derive(Default)]
pub struct Link {
    out: Mutex<Option<mpsc::UnboundedSender<Value>>>,
    import: Mutex<Option<oneshot::Sender<Result<Value, String>>>>,
    connected: Mutex<bool>,
    stop: Mutex<Option<oneshot::Sender<()>>>,
}

/// Send a message to the server when linked (dropped when not).
pub fn send(app: &AppHandle, m: Value) {
    if let Some(tx) = app.state::<Link>().out.lock().unwrap().as_ref() {
        let _ = tx.send(m);
    }
}

fn screen_locked() -> bool {
    std::process::Command::new("/usr/sbin/ioreg")
        .args(["-n", "Root", "-d1", "-a"])
        .output()
        .map(|o| String::from_utf8_lossy(&o.stdout).contains("<key>CGSSessionScreenIsLocked</key>"))
        .unwrap_or(false)
}

fn ws_url(base: &str) -> String {
    let b = base.trim_end_matches('/');
    let b = b.strip_prefix("https://").map(|r| format!("wss://{r}")).or_else(|| b.strip_prefix("http://").map(|r| format!("ws://{r}"))).unwrap_or_else(|| b.to_string());
    format!("{b}/mac/connect")
}

async fn handle(app: &AppHandle, m: Value) {
    match m.get("type").and_then(|t| t.as_str()) {
        Some("run") => {
            let state = app.state::<AppState>();
            let running = !state.runs.lock().unwrap().is_empty();
            let mac = MacState { locked: screen_locked(), ..Default::default() };
            match remote_allowed(&mac, running) {
                Ok(()) => {
                    let _ = app.emit_to("main", "ask", json!({"text": m["text"], "mode": m["mode"], "source": "phone"}));
                }
                Err(reason) => send(app, json!({"type": "run-refused", "reason": reason})),
            }
        }
        Some("stop") => {
            let _ = app.emit_to("main", "shortcut", "stop");
        }
        Some("approval-answer") => {
            let (id, yes) = (m["id"].as_u64().unwrap_or(0), m["yes"].as_bool().unwrap_or(false));
            let runs: Vec<_> = app.state::<AppState>().runs.lock().unwrap().values().cloned().collect();
            for r in runs {
                let _ = r.lock().unwrap().session.approvals.answer(id, yes, Source::Server);
            }
        }
        Some("import") => {
            if let Some(tx) = app.state::<Link>().import.lock().unwrap().take() {
                let _ = tx.send(Ok(m["data"].clone()));
            }
        }
        Some("error") => {
            let msg = m["message"].as_str().unwrap_or("The server refused.").to_string();
            if let Some(tx) = app.state::<Link>().import.lock().unwrap().take() {
                let _ = tx.send(Err(msg.clone()));
            }
            let _ = app.emit("link", json!({"connected": *app.state::<Link>().connected.lock().unwrap(), "error": msg}));
        }
        _ => {}
    }
}

/// Connect (and keep reconnecting, backing off from 2 s to 5 min) while a server is linked.
pub fn start(app: &AppHandle) {
    let state = app.state::<AppState>();
    let Some(url) = state.store.setting::<String>("link_url").ok().flatten() else { return };
    let Some(key) = crate::keys::key_get(KEY) else { return };
    let (stop_tx, mut stop_rx) = oneshot::channel();
    if let Some(old) = app.state::<Link>().stop.lock().unwrap().replace(stop_tx) {
        let _ = old.send(());
    }
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        let mut wait = Duration::from_secs(2);
        loop {
            let (tx, mut rx) = mpsc::unbounded_channel::<Value>();
            if let Ok((mut ws, _)) = tokio_tungstenite::connect_async(ws_url(&url)).await {
                *app.state::<Link>().out.lock().unwrap() = Some(tx);
                let device = std::process::Command::new("/usr/sbin/scutil").args(["--get", "ComputerName"]).output().map(|o| String::from_utf8_lossy(&o.stdout).trim().to_string()).unwrap_or_else(|_| "Mac".into());
                let _ = ws.send(Message::text(json!({"type": "hello", "key": key, "device": device, "version": env!("CARGO_PKG_VERSION")}).to_string())).await;
                *app.state::<Link>().connected.lock().unwrap() = true;
                let _ = app.emit("link", json!({"connected": true}));
                wait = Duration::from_secs(2);
                let mut tick = tokio::time::interval(Duration::from_secs(2));
                let mut beats = 0u32;
                loop {
                    tokio::select! {
                        _ = &mut stop_rx => { let _ = ws.close(None).await; *app.state::<Link>().connected.lock().unwrap() = false; return; }
                        Some(m) = rx.recv() => { if ws.send(Message::text(m.to_string())).await.is_err() { break; } }
                        msg = ws.next() => match msg {
                            Some(Ok(Message::Text(t))) => { if let Ok(v) = serde_json::from_str::<Value>(&t) { handle(&app, v).await; } }
                            Some(Ok(Message::Close(_))) | None | Some(Err(_)) => break,
                            _ => {}
                        },
                        _ = tick.tick() => {
                            beats += 1;
                            let store = app.state::<AppState>().store.clone();
                            for (id, m) in store.upload_peek(50).unwrap_or_default() {
                                if ws.send(Message::text(m.to_string())).await.is_err() { break; }
                                let _ = store.upload_done(id);
                            }
                            if beats.is_multiple_of(10) {
                                let _ = ws.send(Message::text(json!({"type": "ping"}).to_string())).await;
                                let _ = ws.send(Message::text(json!({"type": "state", "locked": screen_locked(), "asleep": false, "display_off": false}).to_string())).await;
                            }
                        }
                    }
                }
            }
            *app.state::<Link>().connected.lock().unwrap() = false;
            *app.state::<Link>().out.lock().unwrap() = None;
            let _ = app.emit("link", json!({"connected": false}));
            tokio::select! {
                _ = &mut stop_rx => return,
                _ = tokio::time::sleep(wait) => {}
            }
            wait = (wait * 2).min(Duration::from_secs(30));
        }
    });
}

#[tauri::command]
pub fn link_connect(app: AppHandle, state: State<'_, AppState>, url: String, key: String) -> Result<(), String> {
    if !url.starts_with("https://") && !url.starts_with("http://localhost") && !url.starts_with("http://127.0.0.1") {
        return Err("Use your server's https:// address.".into());
    }
    security_framework::passwords::set_generic_password("app.deskauto.mac", KEY, key.trim().as_bytes()).map_err(|e| e.to_string())?;
    state.store.set_setting("link_url", &url.trim_end_matches('/'))?;
    start(&app);
    Ok(())
}

#[tauri::command]
pub fn link_status(app: AppHandle, state: State<'_, AppState>) -> Value {
    let url: Option<String> = state.store.setting("link_url").ok().flatten();
    json!({ "linked": url.is_some(), "url": url, "connected": *app.state::<Link>().connected.lock().unwrap() })
}

#[tauri::command]
pub async fn link_import(app: AppHandle, state: State<'_, AppState>) -> Result<deskauto_core::link::ImportSummary, String> {
    if !*app.state::<Link>().connected.lock().unwrap() {
        start(&app); // try again now instead of waiting for the next attempt
        for _ in 0..30 {
            tokio::time::sleep(Duration::from_millis(200)).await;
            if *app.state::<Link>().connected.lock().unwrap() {
                break;
            }
        }
        if !*app.state::<Link>().connected.lock().unwrap() {
            return Err("Not connected to your DeskAuto server: check the address and key in Settings › Server.".into());
        }
        tokio::time::sleep(Duration::from_millis(300)).await; // the server answers hello first
    }
    let (tx, rx) = oneshot::channel();
    *app.state::<Link>().import.lock().unwrap() = Some(tx);
    send(&app, json!({"type": "import-request"}));
    let data = tokio::time::timeout(Duration::from_secs(20), rx).await.map_err(|_| "The server did not answer in 20 s. Try again.".to_string())?.map_err(|e| e.to_string())??;
    if data.is_null() {
        return Err("The server has nothing to import.".into());
    }
    apply_import(&state.store, &data, &mut |provider, key| {
        let _ = security_framework::passwords::set_generic_password("app.deskauto.mac", provider, key.as_bytes());
    })
}

#[tauri::command]
pub fn link_unlink(app: AppHandle, state: State<'_, AppState>) -> Result<(), String> {
    if let Some(s) = app.state::<Link>().stop.lock().unwrap().take() {
        let _ = s.send(());
    }
    *app.state::<Link>().out.lock().unwrap() = None;
    let _ = security_framework::passwords::delete_generic_password("app.deskauto.mac", KEY);
    state.store.set_setting("link_url", &Value::Null)
}
