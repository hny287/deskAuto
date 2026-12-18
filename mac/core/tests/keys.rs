use deskauto_core::keys::{inject, Auth, COMMANDS};

#[test]
fn key_added_only_for_provider_host() {
    let a = inject("anthropic", "https://api.anthropic.com/v1/messages", None).unwrap();
    assert_eq!(a, Auth { header: "x-api-key".into(), prefix: String::new() });
    assert!(inject("anthropic", "https://evil.example/v1/messages", None).is_err());
    assert!(inject("anthropic", "https://api.anthropic.com.evil.example/v1", None).is_err(), "host must match exactly");
    assert!(inject("anthropic", "http://api.anthropic.com/v1/messages", None).is_err(), "https only");
    assert_eq!(inject("openai", "https://api.openai.com/v1/chat/completions", None).unwrap().header, "Authorization");
    assert_eq!(inject("openai", "https://api.openai.com/v1/chat/completions", None).unwrap().prefix, "Bearer ");
    assert_eq!(inject("google", "https://generativelanguage.googleapis.com/v1beta/models", None).unwrap().header, "x-goog-api-key");
    assert!(inject("deepgram", "https://api.deepgram.com/v1/listen", None).is_ok());
    assert!(inject("nope", "https://api.openai.com/", None).is_err());
}

#[test]
fn compatible_uses_saved_host() {
    assert!(inject("compatible:ollama", "http://localhost:11434/v1/chat/completions", Some("http://localhost:11434/v1")).is_ok(), "local http is fine");
    assert!(inject("compatible:or", "https://openrouter.ai/api/v1/chat/completions", Some("https://openrouter.ai/api/v1")).is_ok());
    assert!(inject("compatible:or", "https://other.example/v1", Some("https://openrouter.ai/api/v1")).is_err());
    assert!(inject("compatible:x", "http://192.168.1.5:8000/v1", Some("http://example.com/v1")).is_err());
    assert!(inject("compatible:or", "https://openrouter.ai/api/v1", None).is_err(), "a compatible provider needs its saved base URL");
}

#[test]
fn no_getter_in_command_list() {
    assert!(COMMANDS.contains(&"key_set") && COMMANDS.contains(&"key_has"));
    assert!(!COMMANDS.iter().any(|c| c.contains("key_get") || c.contains("get_key")), "the web view can never read a key");
}
#[test]
fn userinfo_and_backslash_tricks_refused() {
    assert!(inject("anthropic", "https://evil.com\\@api.anthropic.com/v1/messages", None).is_err());
    assert!(inject("anthropic", "https://user@api.anthropic.com/v1/messages", None).is_err());
    assert!(inject("anthropic", "https://evil.com@api.anthropic.com/v1/messages", None).is_err());
}
