use deskauto_core::link::{apply_import, remote_allowed, unattended, MacState, IDLE_UNATTENDED};
use deskauto_core::store::Store;
use serde_json::json;
use std::time::{Duration, Instant};

fn store() -> (std::path::PathBuf, Store) {
    let d = std::env::temp_dir().join(format!("deskauto-link-{}-{:?}", std::process::id(), std::thread::current().id()));
    let _ = std::fs::remove_dir_all(&d);
    let s = Store::open(&d).unwrap();
    (d, s)
}

#[test]
fn locked_mac_refuses_remote_with_reason() {
    let e = remote_allowed(&MacState { locked: true, ..Default::default() }, false).unwrap_err();
    assert!(e.contains("locked"), "{e}");
    assert!(remote_allowed(&MacState { asleep: true, ..Default::default() }, false).unwrap_err().contains("asleep"));
    assert!(remote_allowed(&MacState::default(), false).is_ok());
}
#[test]
fn remote_waits_for_local_run() {
    assert!(remote_allowed(&MacState::default(), true).unwrap_err().contains("busy"));
}
#[test]
fn unattended_after_2_min_idle() {
    let t = Instant::now();
    assert!(!unattended(t, t + Duration::from_secs(60), "local"));
    assert!(unattended(t, t + IDLE_UNATTENDED, "local"));
    assert!(unattended(t, t, "phone"));
    assert!(unattended(t, t, "mcp"));
}
#[test]
fn upload_queue_survives_restart() {
    let (d, s) = store();
    s.upload_push(&json!({"type": "session-event", "session": "s1", "event": {"type": "user", "text": "hi"}})).unwrap();
    s.upload_push(&json!({"type": "session-event", "session": "s1", "event": {"type": "text", "delta": "ok"}})).unwrap();
    drop(s);
    let s = Store::open(&d).unwrap();
    let q = s.upload_peek(10).unwrap();
    assert_eq!(q.len(), 2);
    s.upload_done(q[0].0).unwrap();
    assert_eq!(s.upload_peek(10).unwrap().len(), 1);
}
#[test]
fn import_writes_keys_to_keychain_only() {
    let (d, s) = store();
    let mut kc = vec![];
    let data = json!({"models": [{"name": "Sonnet", "provider": "anthropic", "model": "claude-sonnet-5-5", "vision": true, "contextWindow": 200000, "key": "sk-ant-secret"}, {"name": "Local", "provider": "openai", "model": "gpt-x", "vision": false, "contextWindow": 1000}], "notes": "Priya prefers mornings."});
    let summary = apply_import(&s, &data, &mut |p: &str, k: &str| kc.push((p.to_string(), k.to_string()))).unwrap();
    assert_eq!(kc, vec![("anthropic".to_string(), "sk-ant-secret".to_string())]);
    assert_eq!(summary.models, 2);
    assert_eq!(summary.keys, 1);
    assert_eq!(s.notes_get().unwrap(), "Priya prefers mornings.");
    let setup: serde_json::Value = s.setting("setup").unwrap().unwrap();
    assert_eq!(setup["model"]["model"], "claude-sonnet-5-5");
    drop(s);
    let db = std::fs::read(d.join("deskauto.db")).unwrap();
    assert!(!String::from_utf8_lossy(&db).contains("sk-ant-secret"), "keys never in the store");
}

#[test]
fn import_without_a_key_keeps_the_ai_you_have() {
    let (_d, s) = store();
    s.set_setting("setup", &json!({"kind": "one", "model": {"provider": "openai", "model": "mine"}})).unwrap();
    let sum = apply_import(&s, &json!({"models": [{"name": "Shared", "provider": "anthropic", "model": "claude-sonnet-5-5"}]}), &mut |_: &str, _: &str| {}).unwrap();
    assert!(!sum.ai_set);
    let setup: serde_json::Value = s.setting("setup").unwrap().unwrap();
    assert_eq!(setup["model"]["model"], "mine");
}

#[test]
fn import_without_a_key_sets_the_ai_when_there_is_none() {
    let (_d, s) = store();
    let sum = apply_import(&s, &json!({"models": [{"name": "Local", "provider": "openai", "model": "gpt-x"}]}), &mut |_: &str, _: &str| {}).unwrap();
    assert!(sum.ai_set);
}

#[test]
fn imported_models_are_kept_to_choose_from_without_keys() {
    let (_d, s) = store();
    apply_import(&s, &json!({"models": [
        {"name": "Sonnet", "provider": "anthropic", "model": "claude-sonnet-5-5", "key": "sk-ant-x"},
        {"name": "GPT", "provider": "openai", "model": "gpt-5.5"}
    ]}), &mut |_: &str, _: &str| {}).unwrap();
    let kept: serde_json::Value = s.setting("imported_models").unwrap().unwrap();
    assert_eq!(kept.as_array().unwrap().len(), 2);
    assert_eq!(kept[0]["name"], "Sonnet");
    assert_eq!(kept[0]["has_key"], true);
    assert!(kept[0].get("key").is_none(), "keys stay in the Keychain");
    assert_eq!(kept[1]["has_key"], false);
}
