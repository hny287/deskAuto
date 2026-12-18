//! Keys in the macOS Keychain, and the loop's `fetch` (spec 7, 8): the web view names a provider; Rust adds that
//! provider's key, only for its own host (deskauto_core::keys::inject), and streams the response back.

use crate::state::AppState;
use deskauto_core::keys::inject;
use futures_util::StreamExt;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use tauri::ipc::{Channel, InvokeResponseBody};
use tauri::State;

const SERVICE: &str = "app.deskauto.mac";

pub fn key_get(provider: &str) -> Option<String> {
    security_framework::passwords::get_generic_password(SERVICE, provider).ok().and_then(|b| String::from_utf8(b).ok())
}

#[tauri::command]
pub fn key_set(provider: String, key: String) -> Result<(), String> {
    if key.trim().is_empty() {
        return Err("The key is empty.".into());
    }
    security_framework::passwords::set_generic_password(SERVICE, &provider, key.trim().as_bytes()).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn key_has(provider: String) -> bool {
    key_get(&provider).is_some()
}

#[tauri::command]
pub fn key_delete(provider: String) -> Result<(), String> {
    security_framework::passwords::delete_generic_password(SERVICE, &provider).map_err(|e| e.to_string())
}

#[derive(Deserialize)]
pub struct FetchReq {
    pub provider: String,
    pub url: String,
    #[serde(default = "post")]
    pub method: String,
    #[serde(default)]
    pub headers: Vec<(String, String)>,
    pub body: Option<String>,
}
fn post() -> String {
    "POST".into()
}

#[derive(Serialize)]
pub struct FetchHead {
    pub id: u64,
    pub status: u16,
    pub headers: Vec<(String, String)>,
}

const AUTH_HEADERS: [&str; 4] = ["authorization", "x-api-key", "x-goog-api-key", "api-key"];

/// The loop's fetch: headers come back first; the body streams through `on_chunk` as raw bytes, then
/// `{"end": true}` or `{"error": "..."}`.
#[tauri::command]
pub async fn provider_fetch(state: State<'_, AppState>, req: FetchReq, on_chunk: Channel) -> Result<FetchHead, String> {
    let bases: HashMap<String, String> = state.store.setting("provider_bases").ok().flatten().unwrap_or_default();
    let compatible = req.provider.starts_with("compatible:");
    let auth = inject(&req.provider, &req.url, bases.get(&req.provider).map(|s| s.as_str()))?;
    let key = key_get(&req.provider);
    if key.is_none() && !compatible {
        return Err(format!("No key for {}: add it in Settings › AI.", req.provider));
    }
    let method = reqwest::Method::from_bytes(req.method.as_bytes()).map_err(|e| e.to_string())?;
    let mut rb = state.http.request(method, &req.url);
    for (k, v) in &req.headers {
        if !AUTH_HEADERS.contains(&k.to_lowercase().as_str()) {
            rb = rb.header(k, v);
        }
    }
    if let Some(k) = key {
        rb = rb.header(auth.header.as_str(), format!("{}{}", auth.prefix, k));
    }
    if let Some(b) = req.body {
        rb = rb.body(b);
    }
    let resp = rb.send().await.map_err(|e| format!("Could not reach {}: {e}", req.provider))?;
    let id = {
        let mut n = state.next_fetch.lock().unwrap();
        *n += 1;
        *n
    };
    let head = FetchHead {
        id,
        status: resp.status().as_u16(),
        headers: resp.headers().iter().filter_map(|(k, v)| v.to_str().ok().map(|v| (k.to_string(), v.to_string()))).collect(),
    };
    let (stop_tx, mut stop_rx) = tokio::sync::oneshot::channel();
    state.fetches.lock().unwrap().insert(id, stop_tx);
    let mut stream = resp.bytes_stream();
    let fetches = state.fetches.clone();
    tauri::async_runtime::spawn(async move {
        loop {
            tokio::select! {
                _ = &mut stop_rx => { let _ = on_chunk.send(InvokeResponseBody::Json(r#"{"error":"stopped"}"#.into())); break; }
                next = stream.next() => match next {
                    Some(Ok(bytes)) => { if on_chunk.send(InvokeResponseBody::Raw(bytes.to_vec())).is_err() { break; } }
                    Some(Err(e)) => { let _ = on_chunk.send(InvokeResponseBody::Json(serde_json::json!({"error": e.to_string()}).to_string())); break; }
                    None => { let _ = on_chunk.send(InvokeResponseBody::Json(r#"{"end":true}"#.into())); break; }
                }
            }
        }
        fetches.lock().unwrap().remove(&id);
    });
    Ok(head)
}

#[tauri::command]
pub fn provider_abort(state: State<'_, AppState>, id: u64) {
    if let Some(tx) = state.fetches.lock().unwrap().remove(&id) {
        let _ = tx.send(());
    }
}
