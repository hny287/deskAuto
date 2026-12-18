//! Typing (spec 9.3): set the value of single-line plain fields; elsewhere insert at the caret, then paste, then
//! Unicode keystrokes in chunks of 20. Long or multi-line text goes by paste (autocorrect and auto-closing brackets
//! would change it). Never into secure fields. Verified by what the field now reads or a second signal; on a
//! mismatch the actual value is reported, never retried as an append.

use crate::platform::RawNode;
use std::collections::HashMap;

pub const CHUNK: usize = 20;
pub const PASTE_OVER: usize = 200;

// CGEventFlags masks
pub const FLAG_SHIFT: u64 = 0x0002_0000;
pub const FLAG_CTRL: u64 = 0x0004_0000;
pub const FLAG_ALT: u64 = 0x0008_0000;
pub const FLAG_CMD: u64 = 0x0010_0000;

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum TypePlan {
    SetValue,
    InsertSelected,
    Paste,
    Keystrokes { chunks: Vec<String> },
}

fn single_line(n: &RawNode) -> bool {
    matches!(n.role.as_str(), "AXTextField" | "AXSearchField" | "AXComboBox") || n.subrole.as_deref() == Some("AXSearchField")
}

pub fn chunks(text: &str) -> Vec<String> {
    let cs: Vec<char> = text.chars().collect();
    cs.chunks(CHUNK).map(|c| c.iter().collect()).collect()
}

/// The ways to type `text` into `target`, in the order to try them; empty means never (a secure field).
pub fn plan_typing(target: &RawNode, text: &str) -> Vec<TypePlan> {
    if target.secure {
        return vec![];
    }
    let keys = TypePlan::Keystrokes { chunks: chunks(text) };
    let long = text.contains('\n') || text.chars().count() > PASTE_OVER;
    if long {
        return vec![TypePlan::Paste, TypePlan::InsertSelected, keys];
    }
    if single_line(target) {
        return vec![TypePlan::SetValue, TypePlan::InsertSelected, TypePlan::Paste, keys];
    }
    vec![TypePlan::InsertSelected, TypePlan::Paste, keys]
}

fn plain(s: &str) -> String {
    s.replace(['‘', '’'], "'").replace(['“', '”'], "\"").replace('\u{a0}', " ")
}

pub fn verify_typed(_before: &RawNode, after: &RawNode, text: &str, second_signal: bool) -> Result<(), String> {
    let now = after.value.clone().unwrap_or_default();
    if plain(&now).contains(&plain(text)) || second_signal {
        return Ok(());
    }
    Err(format!("The field now reads \"{}\".", now.chars().take(200).collect::<String>()))
}

/// Characters to key codes for the current keyboard layout (rebuilt when the input source changes), with the US
/// (ASCII) layout for shortcuts, so ⌘Z is the same key on every layout.
#[derive(Clone, Debug, Default)]
pub struct Layout {
    keys: HashMap<char, (u16, u64)>,
}

const US: &[(char, u16)] = &[
    ('a', 0), ('s', 1), ('d', 2), ('f', 3), ('h', 4), ('g', 5), ('z', 6), ('x', 7), ('c', 8), ('v', 9), ('b', 11), ('q', 12), ('w', 13), ('e', 14), ('r', 15), ('y', 16), ('t', 17),
    ('1', 18), ('2', 19), ('3', 20), ('4', 21), ('6', 22), ('5', 23), ('=', 24), ('9', 25), ('7', 26), ('-', 27), ('8', 28), ('0', 29), (']', 30), ('o', 31), ('u', 32), ('[', 33),
    ('i', 34), ('p', 35), ('l', 37), ('j', 38), ('\'', 39), ('k', 40), (';', 41), ('\\', 42), (',', 43), ('/', 44), ('n', 45), ('m', 46), ('.', 47), ('`', 50),
];

const NAMED: &[(&str, u16)] = &[
    ("return", 36), ("tab", 48), ("space", 49), ("backspace", 51), ("escape", 53), ("forwarddelete", 117), ("home", 115), ("end", 119), ("pageup", 116), ("pagedown", 121),
    ("left", 123), ("right", 124), ("down", 125), ("up", 126), ("f1", 122), ("f2", 120), ("f3", 99), ("f4", 118), ("f5", 96), ("f6", 97), ("f7", 98), ("f8", 100), ("f9", 101),
    ("f10", 109), ("f11", 103), ("f12", 111),
];

impl Layout {
    pub fn from_table(t: &[(char, u16, u64)]) -> Self {
        Layout { keys: t.iter().map(|(c, k, f)| (*c, (*k, *f))).collect() }
    }
    pub fn key_for(&self, c: char) -> Option<(u16, u64)> {
        self.keys.get(&c).copied()
    }
    pub fn shortcut(&self, spec: &str) -> Result<(u16, u64), String> {
        let (mods, key) = crate::rules::parse_keys(spec);
        let flags = mods.iter().fold(0, |f, m| {
            f | match *m {
                "cmd" => FLAG_CMD,
                "shift" => FLAG_SHIFT,
                "alt" => FLAG_ALT,
                "ctrl" => FLAG_CTRL,
                _ => 0,
            }
        });
        let code = NAMED.iter().find(|(n, _)| *n == key).map(|(_, c)| *c).or_else(|| {
            let mut cs = key.chars();
            match (cs.next(), cs.next()) {
                (Some(c), None) => US.iter().find(|(u, _)| *u == c).map(|(_, k)| *k),
                _ => None,
            }
        });
        code.map(|c| (c, flags)).ok_or_else(|| format!("Unknown key \"{key}\" in {spec}"))
    }
}
