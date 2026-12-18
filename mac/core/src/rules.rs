//! The safety rules (spec 10): what is never allowed, and what cannot be undone and so needs the user's approval
//! (spec 4.3). Everything else is pre-approved. Keyed on the app, the focused role, the target's name (in the
//! languages below, plus identifiers and tooltips for icon-only buttons), the keys and the menu path.
//! The case file `tests/fixtures/safety-cases.json` pins every rule.

use serde::{Deserialize, Serialize};

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
pub enum ActKind {
    #[default]
    Click,
    Fill,
    Type,
    Paste,
    Select,
    Keys,
    Menu,
    Drag,
    Script,
    Shell,
    Files,
}

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct ActionDesc {
    /// The target app's bundle id.
    pub app: String,
    pub kind: ActKind,
    pub focused_role: Option<String>,
    pub target_role: Option<String>,
    pub target_name: Option<String>,
    pub target_identifier: Option<String>,
    pub target_help: Option<String>,
    /// e.g. "cmd+shift+d"
    pub keys: Option<String>,
    pub menu_path: Option<Vec<String>>,
    /// Text typed or pasted, a shell command or a script.
    pub text: Option<String>,
    /// The window has unsaved changes (AXDocumentEdited).
    pub edited: bool,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum IrrevKind {
    Send,
    Submit,
    Delete,
    Pay,
    Post,
    Credentials,
    Shell,
    CloseUnsaved,
    Quit,
}

impl IrrevKind {
    pub fn as_str(self) -> &'static str {
        match self {
            IrrevKind::Send => "send",
            IrrevKind::Submit => "submit",
            IrrevKind::Delete => "delete",
            IrrevKind::Pay => "pay",
            IrrevKind::Post => "post",
            IrrevKind::Credentials => "credentials",
            IrrevKind::Shell => "shell",
            IrrevKind::CloseUnsaved => "close-unsaved",
            IrrevKind::Quit => "quit",
        }
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub enum Verdict {
    Allow,
    Irreversible { kind: IrrevKind, summary: String },
    Deny { reason: String },
}

/// Names of irreversible buttons and menu items, by language (en, de, fr, es, it, pt, ja, zh-Hans, hi). Longer
/// labels first, so "Empty Trash" wins over a shorter match.
const LABELS: &[(&str, IrrevKind)] = &[
    ("empty trash", IrrevKind::Delete),
    ("delete permanently", IrrevKind::Delete),
    ("papierkorb entleeren", IrrevKind::Delete),
    ("vider la corbeille", IrrevKind::Delete),
    ("vaciar papelera", IrrevKind::Delete),
    ("svuota il cestino", IrrevKind::Delete),
    ("esvaziar lixo", IrrevKind::Delete),
    ("ゴミ箱を空にする", IrrevKind::Delete),
    ("清倒废纸篓", IrrevKind::Delete),
    ("place order", IrrevKind::Pay),
    ("don't save", IrrevKind::CloseUnsaved),
    ("don’t save", IrrevKind::CloseUnsaved),
    ("delete draft", IrrevKind::Delete),
    ("replace", IrrevKind::Delete),
    ("sign in", IrrevKind::Credentials),
    ("log in", IrrevKind::Credentials),
    ("anmelden", IrrevKind::Credentials),
    ("send", IrrevKind::Send),
    ("senden", IrrevKind::Send),
    ("absenden", IrrevKind::Send),
    ("envoyer", IrrevKind::Send),
    ("enviar", IrrevKind::Send),
    ("invia", IrrevKind::Send),
    ("送信", IrrevKind::Send),
    ("发送", IrrevKind::Send),
    ("भेजें", IrrevKind::Send),
    ("submit", IrrevKind::Submit),
    ("soumettre", IrrevKind::Submit),
    ("delete", IrrevKind::Delete),
    ("erase", IrrevKind::Delete),
    ("löschen", IrrevKind::Delete),
    ("supprimer", IrrevKind::Delete),
    ("eliminar", IrrevKind::Delete),
    ("borrar", IrrevKind::Delete),
    ("elimina", IrrevKind::Delete),
    ("excluir", IrrevKind::Delete),
    ("apagar", IrrevKind::Delete),
    ("削除", IrrevKind::Delete),
    ("删除", IrrevKind::Delete),
    ("हटाएं", IrrevKind::Delete),
    ("pay", IrrevKind::Pay),
    ("buy", IrrevKind::Pay),
    ("purchase", IrrevKind::Pay),
    ("bezahlen", IrrevKind::Pay),
    ("kaufen", IrrevKind::Pay),
    ("payer", IrrevKind::Pay),
    ("acheter", IrrevKind::Pay),
    ("pagar", IrrevKind::Pay),
    ("comprar", IrrevKind::Pay),
    ("paga", IrrevKind::Pay),
    ("acquista", IrrevKind::Pay),
    ("支払う", IrrevKind::Pay),
    ("購入", IrrevKind::Pay),
    ("支付", IrrevKind::Pay),
    ("购买", IrrevKind::Pay),
    ("भुगतान करें", IrrevKind::Pay),
    ("खरीदें", IrrevKind::Pay),
    ("post", IrrevKind::Post),
    ("publish", IrrevKind::Post),
    ("veröffentlichen", IrrevKind::Post),
    ("publier", IrrevKind::Post),
    ("publicar", IrrevKind::Post),
    ("pubblica", IrrevKind::Post),
    ("投稿", IrrevKind::Post),
    ("发布", IrrevKind::Post),
    ("पोस्ट करें", IrrevKind::Post),
];

/// Chat and mail apps, where Return and multi-line text send.
pub const CHAT_APPS: &[&str] = &[
    "com.apple.MobileSMS",
    "com.apple.mail",
    "com.tinyspeck.slackmacgap",
    "com.microsoft.teams",
    "com.microsoft.teams2",
    "net.whatsapp.WhatsApp",
    "desktop.WhatsApp",
    "ru.keepcoder.Telegram",
    "com.hnc.Discord",
    "com.microsoft.Outlook",
];

pub const TERMINALS: &[&str] = &["com.apple.Terminal", "com.googlecode.iterm2", "dev.warp.Warp-Stable", "com.mitchellh.ghostty", "net.kovidgoyal.kitty", "io.alacritty"];

const FINDER: &str = "com.apple.finder";

fn norm(s: &str) -> String {
    s.trim().trim_end_matches('…').trim_end_matches("...").trim().to_lowercase()
}

fn label_kind(name: &str) -> Option<IrrevKind> {
    let n = norm(name);
    if n.is_empty() {
        return None;
    }
    LABELS.iter().find_map(|(l, k)| {
        let cjk = !l.is_ascii() && l.chars().all(|c| !c.is_ascii());
        let hit = n == *l || n.starts_with(&format!("{l} ")) || (cjk && n.starts_with(l));
        hit.then_some(*k)
    })
}

/// "ctrl+cmd+q" → (sorted modifiers, key). Aliases: command/⌘, option/opt/alt/⌥, control/⌃, shift/⇧; enter = return;
/// delete = backspace (the Mac's delete key).
pub fn parse_keys(spec: &str) -> (Vec<&'static str>, String) {
    let mut mods = vec![];
    let mut key = String::new();
    for part in spec.to_lowercase().split('+').map(str::trim).filter(|p| !p.is_empty()) {
        match part {
            "cmd" | "command" | "⌘" | "meta" => mods.push("cmd"),
            "shift" | "⇧" => mods.push("shift"),
            "alt" | "opt" | "option" | "⌥" => mods.push("alt"),
            "ctrl" | "control" | "⌃" => mods.push("ctrl"),
            "enter" | "return" | "↩" => key = "return".into(),
            "delete" | "backspace" | "⌫" => key = "backspace".into(),
            "esc" | "escape" | "⎋" => key = "escape".into(),
            k => key = k.into(),
        }
    }
    mods.sort_unstable();
    mods.dedup();
    (mods, key)
}

fn keys_are(spec: &str, want: &str) -> bool {
    parse_keys(spec) == parse_keys(want)
}

const DENY_KEYS: &[(&str, &str)] = &[
    ("ctrl+cmd+q", "locking the screen"),
    ("shift+cmd+q", "logging out"),
    ("alt+shift+cmd+q", "logging out"),
    ("ctrl+alt+cmd+eject", "shutting down"),
    ("ctrl+cmd+eject", "restarting"),
    ("ctrl+alt+cmd+power", "shutting down"),
    ("alt+cmd+escape", "Force Quit"),
];

const DENY_MENU: &[&str] = &["lock screen", "log out", "restart", "shut down", "force quit"];

/// Shell text that is never typed or run. Matched on the command with whitespace collapsed.
fn dangerous_shell(text: &str) -> Option<&'static str> {
    let t: String = text.split_whitespace().collect::<Vec<_>>().join(" ").to_lowercase();
    let ends_at = |pat: &str| {
        t.match_indices(pat).any(|(i, _)| matches!(t[i + pat.len()..].chars().next(), None | Some(' ') | Some('*') | Some(';') | Some('&')))
    };
    for flags in ["-rf", "-fr", "-r -f", "-f -r", "-rf --no-preserve-root"] {
        for root in ["/", "~", "~/", "$home", "/*"] {
            if ends_at(&format!("rm {flags} {root}")) {
                return Some("deleting everything");
            }
        }
    }
    let words: Vec<&str> = t.split([' ', ';', '&', '|']).collect();
    let has_word = |w: &str| words.contains(&w);
    if t.contains("sudo rm") {
        return Some("deleting files as administrator");
    }
    if t.contains("mkfs") || t.contains("diskutil erase") || t.contains("> /dev/disk") || t.contains(">/dev/disk") || t.contains("dd if=") {
        return Some("erasing a disk");
    }
    if t.contains(":(){") || t.contains(": () {") {
        return Some("a fork bomb");
    }
    if t.contains("chmod -r 777 /") {
        return Some("opening up the whole disk");
    }
    if has_word("shutdown") || has_word("reboot") || has_word("halt") {
        return Some("shutting down or restarting");
    }
    None
}

fn target_label(d: &ActionDesc) -> String {
    d.target_name.clone().filter(|n| !n.trim().is_empty()).or_else(|| d.target_help.clone()).or_else(|| d.target_identifier.clone()).unwrap_or_else(|| "this".into())
}

fn irr(kind: IrrevKind, summary: String) -> Verdict {
    Verdict::Irreversible { kind, summary }
}

pub fn classify(d: &ActionDesc) -> Verdict {
    let in_terminal = TERMINALS.contains(&d.app.as_str());
    let in_chat = CHAT_APPS.contains(&d.app.as_str());
    match d.kind {
        ActKind::Shell | ActKind::Script => {
            let text = d.text.clone().unwrap_or_default();
            if let Some(why) = dangerous_shell(&text) {
                return Verdict::Deny { reason: format!("DeskAuto never runs commands that risk {why}") };
            }
            let what = if d.kind == ActKind::Shell { "Run a shell command" } else { "Run a script" };
            irr(IrrevKind::Shell, format!("{what}: {}", text.lines().next().unwrap_or("").chars().take(80).collect::<String>()))
        }
        ActKind::Type | ActKind::Paste | ActKind::Fill => {
            let text = d.text.clone().unwrap_or_default();
            if in_terminal {
                if let Some(why) = dangerous_shell(&text) {
                    return Verdict::Deny { reason: format!("DeskAuto never types commands that risk {why}") };
                }
                if text.contains('\n') {
                    return irr(IrrevKind::Shell, format!("Run in the terminal: {}", text.trim().lines().next().unwrap_or("")));
                }
            }
            if in_chat && text.trim_end().contains('\n') {
                return irr(IrrevKind::Send, "Typing several lines here sends a message".into());
            }
            Verdict::Allow
        }
        ActKind::Keys => {
            let k = d.keys.clone().unwrap_or_default();
            if let Some((_, why)) = DENY_KEYS.iter().find(|(s, _)| keys_are(&k, s)) {
                return Verdict::Deny { reason: format!("DeskAuto never presses the shortcut for {why}") };
            }
            let (mods, key) = parse_keys(&k);
            let plain = mods.is_empty();
            if key == "return" && (mods == ["cmd"] || (plain && in_chat)) {
                return irr(IrrevKind::Send, format!("Pressing {k} sends"));
            }
            if d.app == "com.apple.mail" && keys_are(&k, "cmd+shift+d") {
                return irr(IrrevKind::Send, "Sending this email".into());
            }
            if d.app == FINDER && key == "backspace" && (mods.contains(&"cmd") || matches!(d.focused_role.as_deref(), Some("AXList" | "AXOutline" | "AXBrowser" | "AXTable" | "AXGroup"))) {
                return irr(IrrevKind::Delete, "Deleting the selected items".into());
            }
            if d.edited && keys_are(&k, "cmd+q") {
                return irr(IrrevKind::Quit, "Quitting without saving".into());
            }
            if d.edited && keys_are(&k, "cmd+w") {
                return irr(IrrevKind::CloseUnsaved, "Closing without saving".into());
            }
            Verdict::Allow
        }
        ActKind::Menu => {
            let path = d.menu_path.clone().unwrap_or_default();
            let last = path.last().cloned().unwrap_or_default();
            let apple = path.first().is_some_and(|f| f == "Apple" || f.is_empty() || f == "\u{f8ff}");
            if apple && DENY_MENU.iter().any(|m| norm(&last).starts_with(m)) {
                return Verdict::Deny { reason: format!("DeskAuto never chooses “{last}”") };
            }
            match label_kind(&last) {
                Some(kind) => irr(kind, format!("Choosing “{}”", path.join(" › "))),
                None => Verdict::Allow,
            }
        }
        ActKind::Drag => {
            if d.target_name.as_deref().map(norm).as_deref() == Some("trash") {
                return irr(IrrevKind::Delete, "Moving to the Trash".into());
            }
            Verdict::Allow
        }
        ActKind::Click | ActKind::Select | ActKind::Files => {
            let by_name = d.target_name.as_deref().and_then(label_kind);
            let by_help = || d.target_help.as_deref().and_then(label_kind);
            let by_id = || {
                d.target_identifier.as_deref().and_then(|i| {
                    let i = i.to_lowercase();
                    i.split(|c: char| !c.is_alphanumeric()).find_map(|w| match w {
                        "send" => Some(IrrevKind::Send),
                        "submit" => Some(IrrevKind::Submit),
                        "delete" | "trash" => Some(IrrevKind::Delete),
                        "pay" | "purchase" | "checkout" => Some(IrrevKind::Pay),
                        _ => None,
                    })
                })
            };
            match by_name.or_else(by_help).or_else(by_id) {
                Some(kind) => irr(kind, format!("Pressing “{}”", target_label(d))),
                None => Verdict::Allow,
            }
        }
    }
}
