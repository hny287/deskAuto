//! The Mac tools (spec 6): their names, the call and result shapes shared with the TypeScript loop, and the
//! dispatcher (Task 9).

use serde::{Deserialize, Serialize};

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct ToolCall {
    pub name: String,
    #[serde(default)]
    pub args: serde_json::Value,
}

/// Tools that change something in an app. Refused in Show me; every one passes the guard, the re-check and the rules.
pub const ACTING: &[&str] = &[
    "mac_click", "mac_fill", "mac_type", "mac_paste", "mac_select", "mac_keys", "mac_scroll", "mac_hover", "mac_drag", "mac_menu", "mac_window", "mac_open", "mac_dialog", "mac_click_at", "mac_do",
    "mac_script", "mac_shell", "mac_files",
];

/// The highest-risk tier: off for remote and AI-app tasks unless allowed.
pub const TIER3: &[&str] = &["mac_script", "mac_shell", "mac_files"];
