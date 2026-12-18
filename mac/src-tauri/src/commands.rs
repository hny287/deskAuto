//! The commands the web views call (spec 7, 10). Approvals are answered only from the chat window and the overlay
//! (capabilities/approvals.json), checked again here by window label.

use crate::state::{blocked, ctx, mode_of, AppState, Run};
use deskauto_core::approvals::{Outcome, Source, Via};
use deskauto_core::elements::ElementId;
use deskauto_core::input::{InputGuard, InputSignal};
use deskauto_core::platform::{Platform, WindowId};
use deskauto_core::store::{now_ms, HistoryQuery, NewSession, SessionFull, SessionRow};
use deskauto_core::tools::{cache_find as core_cache_find, cache_learn as core_cache_learn, dispatch, tool_specs as specs, OverlayEvent, Session, ToolCall, ToolResult};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager, State, Window};

#[tauri::command]
pub fn tool_specs() -> Value {
    specs()
}

#[tauri::command]
pub async fn tool(state: State<'_, AppState>, run: String, call: ToolCall) -> Result<ToolResult, String> {
    let r = state.run(&run)?;
    let (input, paused, reread) = {
        let g = r.lock().unwrap();
        (g.input.clone(), g.paused.clone(), g.reread.clone())
    };
    if paused.load(Ordering::SeqCst) {
        return Err("Paused: you took over. Say continue when you're ready.".into());
    }
    let (p, store) = (state.platform.clone(), state.store.clone());
    tauri::async_runtime::spawn_blocking(move || {
        let mut g = r.lock().unwrap();
        if reread.swap(false, Ordering::SeqCst) {
            g.session.invalidate(); // the person changed the screen: read it again
        }
        let mode = g.session.ctx.mode;
        input.lock().unwrap().set_mode(mode);
        input.lock().unwrap().posting(std::time::Instant::now() + Duration::from_secs(60));
        let out = dispatch(p.as_ref(), &store, &mut g.session, &call, Duration::from_secs(10));
        input.lock().unwrap().posting(std::time::Instant::now());
        out
    })
    .await
    .map_err(|e| e.to_string())
}

#[derive(Deserialize)]
pub struct RunMeta {
    pub text: String,
    /// do | show | confirm
    pub mode: String,
    /// local | phone | mcp
    #[serde(default = "local")]
    pub source: String,
    pub client: Option<String>,
    pub target_window: Option<u32>,
}
fn local() -> String {
    "local".into()
}

#[derive(Serialize)]
pub struct RunInfo {
    pub run: String,
    pub target_window: u32,
    pub app: String,
    pub unattended: bool,
}

#[tauri::command]
pub fn run_begin(app: AppHandle, state: State<'_, AppState>, meta: RunMeta) -> Result<RunInfo, String> {
    let p = state.platform.clone();
    let target = meta.target_window.map(WindowId).or_else(|| p.last_used_window()).ok_or("No window to work in: open an app first.")?;
    let win = p.windows().map_err(|e| e.to_string())?.into_iter().find(|w| w.id == target).ok_or("That window is gone.")?;
    let app_name = p.apps().map_err(|e| e.to_string())?.into_iter().find(|a| a.proc.pid == win.proc.pid).map(|a| a.name).unwrap_or_default();
    let store = state.store.clone();
    let drive_default: bool = store.setting("drive_default").ok().flatten().unwrap_or(false);
    let allow_scripts: bool = store.setting("allow_scripts_remote").ok().flatten().unwrap_or(false);
    let mode = mode_of(&meta.mode, drive_default);
    let c = ctx(mode, &meta.source, target, allow_scripts);
    let unattended = c.unattended;
    let emitter = app.clone();
    let mut session = Session::new(c, Box::new(move |e: OverlayEvent| {
        crate::overlay::emit(&emitter, &e);
    }));
    session.blocked = blocked(&store);
    session.shell_allow = store.setting("shell_allow").ok().flatten().unwrap_or_default();
    session.files_roots = store.setting::<Vec<String>>("files_roots").ok().flatten().unwrap_or_default().into_iter().map(Into::into).collect();
    if let Ok(Some(a)) = store.setting("approvals") {
        session.approval_settings = a;
    }
    session.layout = deskauto_macos::layout::current();
    let id = store
        .session_new(&NewSession { text: meta.text.clone(), app: app_name.clone(), source: meta.source.clone(), client: meta.client.clone(), mode: meta.mode.clone(), started: now_ms() })
        .map_err(|e| e.to_string())?;
    let input = Arc::new(Mutex::new(InputGuard::new(mode, win.proc.pid)));
    let (stop, last_input) = (session.stop.clone(), session.last_input.clone());
    state.stops.lock().unwrap().insert(id.clone(), stop.clone());
    let paused = Arc::new(AtomicBool::new(false));
    let reread = Arc::new(AtomicBool::new(false));
    let run = Arc::new(Mutex::new(Run {
        session,
        input: input.clone(),
        paused: paused.clone(),
        reread: reread.clone(),
        tap: None,
        activity: Some(crate::activity::Activity::begin("DeskAuto is working on a task")),
    }));
    // the person can always take over: their input pauses (or with esc esc stops) the run, without waiting for a tool
    let (rid, handle) = (id.clone(), app.clone());
    let tap = deskauto_macos::tap::start(move |ev| {
        let mine = matches!(ev, deskauto_core::input::UserInput::Move { tagged: true, .. } | deskauto_core::input::UserInput::Key { tagged: true, .. } | deskauto_core::input::UserInput::Click { tagged: true, .. });
        if !mine {
            *last_input.lock().unwrap() = std::time::Instant::now();
        }
        let signal = input.lock().unwrap().feed(ev, std::time::Instant::now());
        match signal {
            InputSignal::Pause if !paused.swap(true, Ordering::SeqCst) => {
                stop.store(true, Ordering::SeqCst);
                reread.store(true, Ordering::SeqCst);
            }
            InputSignal::Stop => stop.store(true, Ordering::SeqCst),
            _ => {}
        }
        if signal != InputSignal::None {
            let _ = handle.emit_to("main", "run-input", serde_json::json!({"run": rid, "signal": if signal == InputSignal::Stop { "stop" } else { "pause" }}));
        }
    });
    run.lock().unwrap().tap = tap;
    state.runs.lock().unwrap().insert(id.clone(), run);
    crate::windows::overlay_show(&app);
    crate::overlay::emit(&app, &OverlayEvent::Glow { on: true });
    Ok(RunInfo { run: id, target_window: target.0, app: app_name, unattended })
}

/// Resume after the user took over (they said continue): ids were dropped, the loop reads again.
#[tauri::command]
pub fn run_input(state: State<'_, AppState>, run: String, resume: bool) -> Result<(), String> {
    let r = state.run(&run)?;
    let (paused, stop) = {
        let g = r.try_lock().map_err(|_| "Busy; try again.".to_string())?;
        (g.paused.clone(), g.session.stop.clone())
    };
    paused.store(!resume, Ordering::SeqCst);
    if resume {
        stop.store(false, Ordering::SeqCst);
    }
    Ok(())
}

/// Stop the run now: the running tool stops between steps, waits end, and the loop is told.
#[tauri::command]
pub fn run_stop(state: State<'_, AppState>, run: String) {
    if let Some(s) = state.stops.lock().unwrap().get(&run) {
        s.store(true, Ordering::SeqCst);
    }
}

#[tauri::command]
pub async fn run_end(app: AppHandle, state: State<'_, AppState>, run: String, outcome: String) -> Result<(), String> {
    state.stops.lock().unwrap().remove(&run);
    if let Some(r) = state.runs.lock().unwrap().remove(&run) {
        let mut g = r.lock().unwrap();
        if let Some(t) = g.tap.take() {
            t.stop();
        }
        g.activity = None;
    }
    state.platform.release_held();
    state.store.session_end(&run, &outcome, now_ms()).map_err(|e| e.to_string())?;
    crate::overlay::emit(&app, &OverlayEvent::Hide);
    crate::windows::overlay_hide(&app);
    Ok(())
}

#[tauri::command]
pub fn step_save(state: State<'_, AppState>, run: String, event: Value, picture_b64: Option<String>) -> Result<u64, String> {
    let png = picture_b64.map(|b| crate::b64::decode(&b)).transpose()?;
    let seq = state.store.step_save(&run, &event, png.as_deref())?;
    if state.store.setting::<String>("link_url").ok().flatten().is_some() {
        state.store.upload_push(&serde_json::json!({"type": "session-event", "session": run, "event": event}))?;
    }
    Ok(seq)
}

/// The only way the loop waits: in Rust, so WebKit's timer throttling cannot slow a run.
#[tauri::command]
pub async fn wait_ms(ms: u64) {
    tokio::time::sleep(Duration::from_millis(ms.min(3_600_000))).await;
}

#[tauri::command]
pub async fn approval_wait(app: AppHandle, state: State<'_, AppState>, run: String, id: u64) -> Result<Outcome, String> {
    let r = state.run(&run)?;
    let req = r.lock().unwrap().session.approvals.get(id).cloned().ok_or("No such approval.")?;
    match req.via {
        Via::Countdown { secs } => {
            let at = req.element.and_then(|e| r.lock().unwrap().session.map.get(e).map(|x| x.handle)).and_then(|h| state.platform.refresh(&h).ok().flatten()).and_then(|n| n.frame).unwrap_or_default();
            crate::overlay::emit(&app, &OverlayEvent::Countdown { run: run.clone(), id, secs, summary: req.summary.clone(), detail: req.detail.clone(), at });
        }
        Via::Chat | Via::Dialog => {
            crate::windows::open(&app, "chat");
            let _ = app.emit_to("chat", "approval", &req);
        }
        Via::Phone => {
            crate::link::send(&app, serde_json::json!({"type": "approval", "id": id, "summary": req.summary, "detail": req.detail}));
        }
    }
    let stop = r.lock().unwrap().session.stop.clone();
    loop {
        if stop.load(Ordering::SeqCst) || state.run(&run).is_err() {
            r.lock().unwrap().session.approvals.finish(id);
            crate::overlay::emit(&app, &OverlayEvent::Clear);
            return Ok(Outcome::Cancelled);
        }
        let out = r.lock().unwrap().session.approvals.poll(id, state.platform.now());
        if let Some(o) = out {
            if o != Outcome::Approved {
                r.lock().unwrap().session.approvals.finish(id);
            }
            if req.via == Via::Phone {
                crate::link::send(&app, serde_json::json!({"type": "approval-done", "id": id}));
            }
            crate::overlay::emit(&app, &OverlayEvent::Clear);
            return Ok(o);
        }
        tokio::time::sleep(Duration::from_millis(100)).await;
    }
}

#[tauri::command]
pub async fn approval_answer(window: Window, state: State<'_, AppState>, run: String, id: u64, yes: bool) -> Result<(), String> {
    let label = window.label();
    let source = if label == "chat" {
        Source::Chat
    } else if label.starts_with("overlay") {
        Source::Countdown
    } else {
        return Err("Only you can approve this, on screen or in the chat.".into());
    };
    let r = state.run(&run)?;
    let input = r.lock().unwrap().input.clone();
    if yes && input.lock().unwrap().approvals_blocked(std::time::Instant::now()) {
        return Err("DeskAuto is acting right now; approve again in a moment.".into());
    }
    let res = r.lock().unwrap().session.approvals.answer(id, yes, source);
    res
}

#[tauri::command]
pub fn session_list(state: State<'_, AppState>, q: HistoryQuery) -> Result<Vec<SessionRow>, String> {
    state.store.sessions(&q)
}
#[tauri::command]
pub fn session_get(state: State<'_, AppState>, id: String) -> Result<SessionFull, String> {
    state.store.session(&id)
}
#[tauri::command]
pub fn session_delete(state: State<'_, AppState>, id: String) -> Result<(), String> {
    state.store.session_delete(&id)
}
#[tauri::command]
pub fn picture(state: State<'_, AppState>, id: String) -> Result<tauri::ipc::Response, String> {
    let p = state.store.picture_path(&id).ok_or("No such picture.")?;
    std::fs::read(p).map(tauri::ipc::Response::new).map_err(|e| e.to_string())
}
#[tauri::command]
pub fn notes_get(state: State<'_, AppState>) -> Result<String, String> {
    state.store.notes_get()
}
#[tauri::command]
pub fn notes_set(state: State<'_, AppState>, md: String) -> Result<(), String> {
    state.store.notes_set(&md)
}
#[tauri::command]
pub fn memory_search(state: State<'_, AppState>, q: String) -> Result<Vec<deskauto_core::store::Hit>, String> {
    state.store.memory_search(&q, 12)
}
#[tauri::command]
pub async fn cache_find(state: State<'_, AppState>, run: String, wording: String) -> Result<Option<u64>, String> {
    let r = state.run(&run)?;
    let mut g = r.lock().unwrap();
    Ok(core_cache_find(state.platform.as_ref(), &state.store, &mut g.session, &wording)?.map(|i| i.0))
}
#[tauri::command]
pub async fn cache_learn(state: State<'_, AppState>, run: String, wording: String, id: u64) -> Result<(), String> {
    let r = state.run(&run)?;
    let mut g = r.lock().unwrap();
    core_cache_learn(state.platform.as_ref(), &state.store, &mut g.session, &wording, ElementId(id))
}
#[tauri::command]
pub fn cache_clear(state: State<'_, AppState>, bundle: Option<String>) -> Result<(), String> {
    state.store.cache_clear(bundle.as_deref())
}
#[tauri::command]
pub fn cache_stats(state: State<'_, AppState>) -> Result<(u64, u64), String> {
    state.store.cache_stats()
}
#[tauri::command]
pub fn setting_get(state: State<'_, AppState>, k: String) -> Result<Option<Value>, String> {
    state.store.setting(&k)
}
#[tauri::command]
pub fn setting_set(app: AppHandle, state: State<'_, AppState>, k: String, v: Value) -> Result<(), String> {
    state.store.set_setting(&k, &v)?;
    if k == "shortcuts" {
        crate::hotkeys::register(&app);
    }
    let _ = app.emit("setting", serde_json::json!({"k": k}));
    Ok(())
}
#[tauri::command]
pub fn window_open(app: AppHandle, which: String) {
    crate::windows::open(&app, &which);
}
#[tauri::command]
pub fn window_hide(app: AppHandle, which: String) {
    if let Some(w) = app.get_webview_window(&which) {
        let _ = w.hide();
    }
}
#[tauri::command]
pub fn overlay(app: AppHandle, event: OverlayEvent) {
    crate::overlay::emit(&app, &event);
}
#[tauri::command]
pub fn set_manual_accessibility(state: State<'_, AppState>, pid: i32) -> Result<(), String> {
    let p = state.platform.apps().map_err(|e| e.to_string())?.into_iter().find(|a| a.proc.pid == pid).ok_or("No such app.")?;
    state.platform.set_manual_accessibility(&p.proc).map_err(|e| e.to_string())
}
