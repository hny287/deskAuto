//! Keys never reach the web view (spec 7, 10): the loop names a provider, Rust adds that provider's key from the
//! Keychain, and only when the request goes to that provider's own host. There is no command that returns a key.

use serde::{Deserialize, Serialize};

/// Every command the app offers the web view. There is deliberately no key getter. (build.rs makes a permission
/// per command from this list; capabilities grant them per window.)
pub const COMMANDS: &[&str] = &[
    "tool", "tool_specs", "run_begin", "run_end", "run_input", "run_stop", "step_save", "wait_ms", "provider_fetch", "provider_abort", "key_set", "key_has", "key_delete", "approval_wait", "approval_answer", "session_list",
    "session_get", "session_delete", "picture", "notes_get", "notes_set", "memory_search", "cache_find", "cache_learn", "cache_clear", "cache_stats", "setting_get", "setting_set", "window_open",
    "window_hide", "overlay", "menu_set", "hotkeys_pause", "diag_log", "diag_report", "check_setup", "voice_start", "voice_stop", "sound_play", "link_connect", "link_status", "link_import", "link_unlink", "mcp_status", "mcp_set",
    "mcp_token_new", "mcp_token_revoke", "update_check", "update_install", "update_open_page", "gif_export", "open_settings_pane", "set_manual_accessibility",
];

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Auth {
    pub header: String,
    pub prefix: String,
}

/// (provider, host, header, prefix)
pub const HOSTS: &[(&str, &str, &str, &str)] = &[
    ("anthropic", "api.anthropic.com", "x-api-key", ""),
    ("openai", "api.openai.com", "Authorization", "Bearer "),
    ("google", "generativelanguage.googleapis.com", "x-goog-api-key", ""),
    ("jev", "api.typesafe.ai", "Authorization", "Bearer "),
    ("deepgram", "api.deepgram.com", "Authorization", "Token "),
    ("assemblyai", "api.assemblyai.com", "Authorization", ""),
];

/// (scheme, host, port) of a URL.
fn origin(url: &str) -> Option<(String, String, Option<u16>)> {
    let (scheme, rest) = url.split_once("://")?;
    let authority = rest.split(['/', '?', '#']).next()?;
    // userinfo and backslashes are parsed differently by different URL parsers: never send a key to such a URL
    if authority.contains(['@', '\\']) || rest.starts_with('\\') {
        return None;
    }
    let (host, port) = match authority.rsplit_once(':') {
        Some((h, p)) if !h.ends_with(']') || p.chars().all(|c| c.is_ascii_digit()) => (h, p.parse().ok()),
        _ => (authority, None),
    };
    Some((scheme.to_lowercase(), host.to_lowercase(), port))
}

fn local(host: &str) -> bool {
    host == "localhost" || host == "127.0.0.1" || host == "[::1]" || host.ends_with(".local")
}

/// The header to add for `provider` on a request to `url`; an error when the URL is not that provider's host.
/// `compatible:<name>` providers use the base URL the user saved for them.
pub fn inject(provider: &str, url: &str, saved_base: Option<&str>) -> Result<Auth, String> {
    let (scheme, host, port) = origin(url).ok_or("not a URL")?;
    if let Some(_name) = provider.strip_prefix("compatible:") {
        let base = saved_base.ok_or("This provider has no saved base URL.")?;
        let (bs, bh, bp) = origin(base).ok_or("The saved base URL is not a URL.")?;
        if (scheme, &host, port) != (bs.clone(), &bh, bp) {
            return Err(format!("The key for {provider} is only sent to {bh}."));
        }
        if bs != "https" && !local(&bh) {
            return Err("A key is only sent over https (or to this Mac).".into());
        }
        return Ok(Auth { header: "Authorization".into(), prefix: "Bearer ".into() });
    }
    let (_, want, header, prefix) = HOSTS.iter().find(|h| h.0 == provider).ok_or_else(|| format!("Unknown provider {provider}."))?;
    if scheme != "https" || host != *want || port.is_some_and(|p| p != 443) {
        return Err(format!("The key for {provider} is only sent to https://{want}."));
    }
    Ok(Auth { header: header.to_string(), prefix: prefix.to_string() })
}
