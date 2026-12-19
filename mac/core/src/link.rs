//! The optional DeskAuto server link (spec 10, 13): when a task counts as unattended, when a remote start is
//! refused, and applying "Import configuration" (models and notes into the store; keys only into the Keychain).

#[cfg(feature = "store")]
use crate::store::Store;
use serde::{Deserialize, Serialize};
use std::time::{Duration, Instant};

/// No local input for this long and a task counts as unattended (no countdowns; approvals go to the phone).
pub const IDLE_UNATTENDED: Duration = Duration::from_secs(120);

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct MacState {
    pub locked: bool,
    pub asleep: bool,
    pub display_off: bool,
}

pub fn unattended(last_local_input: Instant, now: Instant, source: &str) -> bool {
    source != "local" || now.saturating_duration_since(last_local_input) >= IDLE_UNATTENDED
}

/// A task from the phone or dashboard runs only on an awake, unlocked Mac with nothing else running; it never unlocks.
pub fn remote_allowed(state: &MacState, running: bool) -> Result<(), String> {
    if state.locked {
        return Err("Your Mac is locked: DeskAuto does not unlock it. Unlock it and start again.".into());
    }
    if state.asleep || state.display_off {
        return Err("Your Mac is asleep: wake it and start again.".into());
    }
    if running {
        return Err("Your Mac is busy with another task: try again when it is done.".into());
    }
    Ok(())
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct ImportSummary {
    pub models: usize,
    pub keys: usize,
    pub notes: bool,
    /// The imported model became this Mac's AI (it came with a key, or the Mac had none set).
    pub ai_set: bool,
}

/// Apply an import from the server: the first model with a key (else the first) becomes the AI; keys go to
/// `keychain` and never into the store.
#[cfg(feature = "store")]
pub fn apply_import(store: &Store, data: &serde_json::Value, keychain: &mut dyn FnMut(&str, &str)) -> Result<ImportSummary, String> {
    let models = data.get("models").and_then(|m| m.as_array()).cloned().unwrap_or_default();
    let mut keys = 0;
    for m in &models {
        if let (Some(p), Some(k)) = (m.get("provider").and_then(|x| x.as_str()), m.get("key").and_then(|x| x.as_str())) {
            keychain(p, k);
            keys += 1;
        }
    }
    // keep every imported model (never its key) so Settings › AI can offer them
    let kept: Vec<serde_json::Value> = models
        .iter()
        .map(|m| serde_json::json!({ "name": m.get("name").cloned().unwrap_or_default(), "provider": m.get("provider").cloned().unwrap_or_default(),
            "model": m.get("model").cloned().unwrap_or_default(), "contextWindow": m.get("contextWindow").cloned().unwrap_or_default(), "has_key": m.get("key").is_some() }))
        .collect();
    store.set_setting("imported_models", &kept)?;
    let has_setup = store.setting::<serde_json::Value>("setup")?.is_some_and(|v| !v.is_null());
    let pick = models.iter().find(|m| m.get("key").is_some()).or(if has_setup { None } else { models.first() });
    let ai_set = pick.is_some();
    if let Some(m) = pick {
        let provider = match m.get("provider").and_then(|x| x.as_str()).unwrap_or("") {
            p @ ("anthropic" | "openai" | "google") => p.to_string(),
            _ => "compatible".into(),
        };
        let choice = serde_json::json!({ "provider": provider, "model": m.get("model").cloned().unwrap_or_default(), "contextTokens": m.get("contextWindow").cloned().unwrap_or_default() });
        store.set_setting("setup", &serde_json::json!({ "kind": "one", "model": choice }))?;
    }
    let notes = data.get("notes").and_then(|n| n.as_str());
    if let Some(n) = notes {
        store.notes_set(n)?;
    }
    Ok(ImportSummary { models: models.len(), keys, notes: notes.is_some(), ai_set })
}
