//! DeskAuto's MCP server (spec 12.5), set up only in the Mac app: JSON-RPC over HTTP on this Mac
//! (http://127.0.0.1:<port>/mcp), a bearer token per client, and a tunnel for AI apps on the web (crate::tunnel).
//! Every MCP task is a normal session in History, marked with its client, and unattended: approvals, never countdowns.

use crate::state::AppState;
use deskauto_core::approvals::Source;
use deskauto_core::mcp::{mcp_tools, Tokens};
use deskauto_core::platform::{Platform, ShotTarget};
use deskauto_core::store::{now_ms, HistoryQuery};
use serde_json::{json, Value};
use std::sync::Mutex;
use tauri::{AppHandle, Emitter, Manager, State};

pub const PORT: u16 = 47420;

#[derive(Default)]
pub struct Mcp {
    server: Mutex<Option<std::sync::Arc<tiny_http::Server>>>,
}

fn tokens(app: &AppHandle) -> Tokens {
    app.state::<AppState>().store.setting("mcp_tokens").ok().flatten().unwrap_or_default()
}

fn text(t: impl Into<String>, error: bool) -> Value {
    json!({ "content": [{ "type": "text", "text": t.into() }], "isError": error })
}

fn call(app: &AppHandle, client: &str, name: &str, a: &Value) -> Value {
    let state = app.state::<AppState>();
    match name {
        "start_task" => {
            let Some(t) = a.get("text").and_then(|x| x.as_str()).filter(|t| !t.trim().is_empty()) else { return text("Give `text`: what to do.", true) };
            if !state.runs.lock().unwrap().is_empty() {
                return text("DeskAuto is busy with another task on this Mac: try again when it is done.", true);
            }
            let mode = if a.get("mode").and_then(|x| x.as_str()) == Some("show") { "show" } else { "do" };
            let _ = app.emit_to("main", "ask", json!({"text": t, "mode": mode, "source": "mcp", "client": client}));
            text("Started on the Mac. Follow it with task_status; anything irreversible waits for an answer.", false)
        }
        "task_status" => {
            let running = !state.runs.lock().unwrap().is_empty();
            let waiting: Vec<Value> = state.runs.lock().unwrap().values().flat_map(|r| r.lock().unwrap().session.approvals.waiting().into_iter().map(|q| json!({"id": q.id, "question": format!("{} {}", q.summary, q.detail)})).collect::<Vec<_>>()).collect();
            let last = state.store.sessions(&HistoryQuery { limit: Some(1), ..Default::default() }).ok().and_then(|v| v.into_iter().next());
            let steps: Vec<String> = last.as_ref().and_then(|s| state.store.session(&s.id).ok()).map(|f| f.events.iter().filter_map(|e| e.get("summary").and_then(|x| x.as_str()).map(String::from)).rev().take(8).collect()).unwrap_or_default();
            text(serde_json::to_string_pretty(&json!({"running": running, "task": last.map(|s| json!({"id": s.id, "text": s.text, "outcome": s.outcome})), "latest_steps": steps, "waiting_for_answer": waiting})).unwrap_or_default(), false)
        }
        "answer" => {
            let (id, yes) = (a.get("id").and_then(|x| x.as_u64()).unwrap_or(0), a.get("yes").and_then(|x| x.as_bool()).unwrap_or(false));
            let ok = state.runs.lock().unwrap().values().any(|r| r.lock().unwrap().session.approvals.answer(id, yes, Source::Server).is_ok());
            if !ok {
                let _ = app.emit_to("main", "confirm-answer", json!({"id": id, "yes": yes}));
            }
            text(if yes { "Answered yes." } else { "Answered no." }, false)
        }
        "stop_task" => {
            let _ = app.emit_to("main", "shortcut", "stop");
            text("Stopping.", false)
        }
        "list_sessions" => {
            let n = a.get("limit").and_then(|x| x.as_u64()).unwrap_or(10).min(50) as u32;
            let rows = state.store.sessions(&HistoryQuery { limit: Some(n), ..Default::default() }).unwrap_or_default();
            text(serde_json::to_string_pretty(&rows).unwrap_or_default(), false)
        }
        "get_session" => match state.store.session(a.get("id").and_then(|x| x.as_str()).unwrap_or("")) {
            Ok(f) => text(serde_json::to_string_pretty(&f.events).unwrap_or_default(), false),
            Err(e) => text(e, true),
        },
        "screenshot" if state.store.setting::<bool>("mcp_screenshot").ok().flatten().unwrap_or(false) => {
            let Some(w) = state.platform.last_used_window() else { return text("No window to show.", true) };
            match state.platform.screenshot(ShotTarget::Window(w), (1280, 800), &[]) {
                Ok(s) => json!({"content": [{"type": "image", "data": deskauto_core::store_b64(&s.png), "mimeType": "image/png"}]}),
                Err(e) => text(e.to_string(), true),
            }
        }
        other => text(format!("Unknown tool {other}."), true),
    }
}

fn respond(id: &Value, result: Value) -> String {
    json!({"jsonrpc": "2.0", "id": id, "result": result}).to_string()
}

fn handle(app: &AppHandle, mut req: tiny_http::Request) {
    use tiny_http::{Header, Response};
    let json_hdr = Header::from_bytes("Content-Type", "application/json").expect("header");
    if req.url() != "/mcp" || *req.method() != tiny_http::Method::Post {
        let _ = req.respond(Response::from_string("DeskAuto MCP: POST /mcp").with_status_code(405));
        return;
    }
    let bearer = req.headers().iter().find(|h| h.field.equiv("Authorization")).map(|h| h.value.as_str().trim_start_matches("Bearer ").trim().to_string()).unwrap_or_default();
    let mut toks = tokens(app);
    let Some(client) = toks.check(&bearer, now_ms()) else {
        let _ = req.respond(Response::from_string(r#"{"error":"A DeskAuto token is needed (Settings › AI apps)."}"#).with_status_code(401).with_header(json_hdr));
        return;
    };
    let _ = app.state::<AppState>().store.set_setting("mcp_tokens", &toks);
    let mut body = String::new();
    let _ = std::io::Read::read_to_string(&mut std::io::Read::take(req.as_reader(), 1_000_000), &mut body);
    let Ok(m) = serde_json::from_str::<Value>(&body) else {
        let _ = req.respond(Response::from_string(r#"{"jsonrpc":"2.0","error":{"code":-32700,"message":"parse error"}}"#).with_status_code(400).with_header(json_hdr));
        return;
    };
    let id = m.get("id").cloned().unwrap_or(Value::Null);
    let out = match m.get("method").and_then(|x| x.as_str()).unwrap_or("") {
        "initialize" => Some(respond(&id, json!({"protocolVersion": "2025-06-18", "capabilities": {"tools": {}}, "serverInfo": {"name": "DeskAuto for Mac", "version": env!("CARGO_PKG_VERSION")}}))),
        "tools/list" => {
            let shot = app.state::<AppState>().store.setting::<bool>("mcp_screenshot").ok().flatten().unwrap_or(false);
            Some(respond(&id, json!({"tools": mcp_tools(shot)})))
        }
        "tools/call" => {
            let p = m.get("params").cloned().unwrap_or_default();
            Some(respond(&id, call(app, &client, p.get("name").and_then(|x| x.as_str()).unwrap_or(""), &p.get("arguments").cloned().unwrap_or_default())))
        }
        "ping" => Some(respond(&id, json!({}))),
        _ if m.get("id").is_none() => None, // a notification
        other => Some(json!({"jsonrpc": "2.0", "id": id, "error": {"code": -32601, "message": format!("no method {other}")}}).to_string()),
    };
    let _ = match out {
        Some(s) => req.respond(Response::from_string(s).with_header(json_hdr)),
        None => req.respond(Response::empty(202)),
    };
}

pub fn start(app: &AppHandle) -> Result<(), String> {
    let mcp = app.state::<Mcp>();
    if mcp.server.lock().unwrap().is_some() {
        return Ok(());
    }
    let server = std::sync::Arc::new(tiny_http::Server::http(("127.0.0.1", PORT)).map_err(|e| format!("Port {PORT} is taken: {e}"))?);
    *mcp.server.lock().unwrap() = Some(server.clone());
    let app = app.clone();
    std::thread::Builder::new()
        .name("deskauto-mcp".into())
        .spawn(move || {
            for req in server.incoming_requests() {
                let a = app.clone();
                std::thread::spawn(move || handle(&a, req));
            }
        })
        .map_err(|e| e.to_string())?;
    Ok(())
}

pub fn stop(app: &AppHandle) {
    if let Some(s) = app.state::<Mcp>().server.lock().unwrap().take() {
        s.unblock();
    }
}

#[tauri::command]
pub fn mcp_status(app: AppHandle, state: State<'_, AppState>) -> Value {
    let on = app.state::<Mcp>().server.lock().unwrap().is_some();
    let toks: Tokens = state.store.setting("mcp_tokens").ok().flatten().unwrap_or_default();
    json!({ "on": on, "local": format!("http://127.0.0.1:{PORT}/mcp"), "tunnel": crate::tunnel::url(&app), "clients": toks.list(),
            "screenshot": state.store.setting::<bool>("mcp_screenshot").ok().flatten().unwrap_or(false) })
}

#[tauri::command]
pub fn mcp_set(app: AppHandle, state: State<'_, AppState>, on: bool, tunnel: Option<String>, screenshot: Option<bool>) -> Result<Value, String> {
    if let Some(s) = screenshot {
        state.store.set_setting("mcp_screenshot", &s)?;
    }
    state.store.set_setting("mcp_on", &on)?;
    if on {
        start(&app)?;
        crate::tunnel::set(&app, tunnel.as_deref().unwrap_or("local"), PORT)?;
    } else {
        crate::tunnel::set(&app, "local", PORT)?;
        stop(&app);
    }
    Ok(mcp_status(app.clone(), state))
}

#[tauri::command]
pub fn mcp_token_new(state: State<'_, AppState>, name: String) -> Result<String, String> {
    let mut t: Tokens = state.store.setting("mcp_tokens").ok().flatten().unwrap_or_default();
    let token = t.create(name.trim(), now_ms());
    state.store.set_setting("mcp_tokens", &t)?;
    Ok(token)
}

#[tauri::command]
pub fn mcp_token_revoke(state: State<'_, AppState>, name: String) -> Result<(), String> {
    let mut t: Tokens = state.store.setting("mcp_tokens").ok().flatten().unwrap_or_default();
    t.revoke(&name);
    state.store.set_setting("mcp_tokens", &t)
}
