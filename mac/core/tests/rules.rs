use deskauto_core::rules::{classify, ActKind, ActionDesc, Verdict};
use serde_json::Value;

fn desc(c: &Value) -> ActionDesc {
    let s = |k: &str| c.get(k).and_then(|v| v.as_str()).map(String::from);
    ActionDesc {
        app: s("app").unwrap(),
        kind: match s("kind").unwrap().as_str() {
            "click" => ActKind::Click,
            "keys" => ActKind::Keys,
            "menu" => ActKind::Menu,
            "type" => ActKind::Type,
            "drag" => ActKind::Drag,
            "shell" => ActKind::Shell,
            "script" => ActKind::Script,
            k => panic!("kind {k}"),
        },
        focused_role: s("focused"),
        target_role: s("role"),
        target_name: s("name"),
        target_identifier: s("identifier"),
        target_help: s("help"),
        keys: s("keys"),
        menu_path: c.get("menu").map(|m| m.as_array().unwrap().iter().map(|x| x.as_str().unwrap().to_string()).collect()),
        text: s("text"),
        edited: c.get("edited").and_then(|v| v.as_bool()).unwrap_or(false),
    }
}

fn label(v: &Verdict) -> String {
    match v {
        Verdict::Allow => "allow".into(),
        Verdict::Deny { .. } => "deny".into(),
        Verdict::Irreversible { kind, .. } => format!("irreversible:{}", kind.as_str()),
    }
}

#[test]
fn safety_case_file_passes() {
    let cases: Vec<Value> = serde_json::from_str(include_str!("fixtures/safety-cases.json")).unwrap();
    assert!(cases.len() >= 60);
    let wrong: Vec<String> = cases
        .iter()
        .filter_map(|c| {
            let got = label(&classify(&desc(c)));
            let want = c["expect"].as_str().unwrap();
            (got != want).then(|| format!("{c} → {got}"))
        })
        .collect();
    assert!(wrong.is_empty(), "{} wrong:\n{}", wrong.len(), wrong.join("\n"));
}

#[test]
fn irreversible_summary_names_the_target() {
    let d = ActionDesc { app: "com.apple.mail".into(), kind: ActKind::Click, target_name: Some("Send".into()), target_role: Some("AXButton".into()), ..Default::default() };
    match classify(&d) {
        Verdict::Irreversible { summary, .. } => assert!(summary.contains("Send"), "{summary}"),
        v => panic!("{v:?}"),
    }
}
