use deskauto_core::mcp::{mcp_tools, McpGate, Tokens};

#[test]
fn token_shown_once_stored_hashed() {
    let mut t = Tokens::default();
    let shown = t.create("Claude", 1000);
    assert!(shown.starts_with("dkm_") && shown.len() > 30);
    let saved = serde_json::to_string(&t).unwrap();
    assert!(!saved.contains(&shown), "only the hash is kept");
    assert_eq!(t.check(&shown, 2000).as_deref(), Some("Claude"));
    assert_eq!(t.list()[0].last_used, Some(2000));
}
#[test]
fn bad_token_refused() {
    let mut t = Tokens::default();
    let shown = t.create("ChatGPT", 1);
    assert!(t.check("dkm_wrong", 2).is_none());
    assert!(t.check("", 2).is_none());
    t.revoke("ChatGPT");
    assert!(t.check(&shown, 3).is_none(), "revoked");
}
#[test]
fn screenshot_tool_off_by_default() {
    let names = |on: bool| mcp_tools(on).iter().map(|t| t["name"].as_str().unwrap().to_string()).collect::<Vec<_>>();
    assert_eq!(names(false), vec!["start_task", "task_status", "answer", "stop_task", "list_sessions", "get_session"]);
    assert!(names(true).contains(&"screenshot".to_string()));
    assert!(mcp_tools(false).iter().all(|t| t["inputSchema"]["type"] == "object"));
}
#[test]
fn one_task_at_a_time() {
    let mut g = McpGate::default();
    g.begin("r1").unwrap();
    assert!(g.begin("r2").unwrap_err().contains("busy"));
    g.end("r1");
    assert!(g.begin("r2").is_ok());
}
