//! MCP for AI apps (spec 12.5): DeskAuto's own MCP server lets Claude, ChatGPT and other clients start and follow
//! tasks on this Mac. Clients authenticate with a token per client: shown once, kept only as a SHA-256 hash,
//! revocable. One task at a time; MCP tasks are unattended (approvals, never countdowns).

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct TokenInfo {
    pub name: String,
    pub hash: String,
    pub created: i64,
    pub last_used: Option<i64>,
}

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
pub struct Tokens(Vec<TokenInfo>);

fn hash(s: &str) -> String {
    Sha256::digest(s.as_bytes()).iter().map(|b| format!("{b:02x}")).collect()
}

fn random_token() -> String {
    let mut bytes = [0u8; 24];
    if std::fs::File::open("/dev/urandom").and_then(|mut f| std::io::Read::read_exact(&mut f, &mut bytes)).is_err() {
        let t = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_nanos()).unwrap_or(0);
        bytes.iter_mut().enumerate().for_each(|(i, b)| *b = (t >> (i % 16 * 8)) as u8 ^ i as u8);
    }
    format!("dkm_{}", bytes.iter().map(|b| format!("{b:02x}")).collect::<String>())
}

impl Tokens {
    /// A new token for a client (replacing any with that name); the token itself is returned once.
    pub fn create(&mut self, name: &str, now: i64) -> String {
        self.revoke(name);
        let t = random_token();
        self.0.push(TokenInfo { name: name.to_string(), hash: hash(&t), created: now, last_used: None });
        t
    }
    pub fn check(&mut self, token: &str, now: i64) -> Option<String> {
        if !token.starts_with("dkm_") {
            return None;
        }
        let h = hash(token);
        let t = self.0.iter_mut().find(|t| t.hash == h)?;
        t.last_used = Some(now);
        Some(t.name.clone())
    }
    pub fn revoke(&mut self, name: &str) {
        self.0.retain(|t| t.name != name);
    }
    pub fn list(&self) -> &[TokenInfo] {
        &self.0
    }
}

/// One task at a time, from any source.
#[derive(Default)]
pub struct McpGate {
    running: Option<String>,
}

impl McpGate {
    pub fn begin(&mut self, run: &str) -> Result<(), String> {
        if self.running.is_some() {
            return Err("DeskAuto is busy with another task on this Mac: try again when it is done.".into());
        }
        self.running = Some(run.to_string());
        Ok(())
    }
    pub fn end(&mut self, run: &str) {
        if self.running.as_deref() == Some(run) {
            self.running = None;
        }
    }
}

fn t(name: &str, description: &str, props: Value, required: &[&str]) -> Value {
    json!({ "name": name, "description": description, "inputSchema": { "type": "object", "properties": props, "required": required } })
}

/// The MCP tools (spec 12.5); `screenshot` only when the person turned it on.
pub fn mcp_tools(screenshot: bool) -> Vec<Value> {
    let mut v = vec![
        t("start_task", "Start a task on the person's Mac: DeskAuto reads apps and clicks and types, with the person able to watch and stop it. Irreversible steps (sending, deleting, paying) need the person's approval.", json!({"text": {"type": "string"}, "mode": {"type": "string", "enum": ["do", "show"]}}), &["text"]),
        t("task_status", "The running or last task: its status, the steps so far and anything waiting for an answer.", json!({}), &[]),
        t("answer", "Answer a question the task asked (yes or no).", json!({"id": {"type": "integer"}, "yes": {"type": "boolean"}}), &["id", "yes"]),
        t("stop_task", "Stop the running task.", json!({}), &[]),
        t("list_sessions", "Recent tasks on this Mac.", json!({"limit": {"type": "integer"}}), &[]),
        t("get_session", "One task's steps.", json!({"id": {"type": "string"}}), &["id"]),
    ];
    if screenshot {
        v.push(t("screenshot", "A picture of the window DeskAuto is working in.", json!({}), &[]));
    }
    v
}
