//! A window as a compact element list (spec 6.1, 9.2), in the same grammar as the Chrome extension's `ax.ts`:
//! `[id] role "name" = value (states)`, `## headings`, and the text actually shown. What is on top comes first (menus,
//! popovers, sheets, dialogs, then the window); dialog text stays with its buttons. After the first read, only changed
//! and new lines are sent (`*` marks new ids). Long windows keep their head and tail.

use crate::elements::{ElementId, ElementMap};
use crate::platform::*;
use serde::{Deserialize, Serialize};
use std::collections::hash_map::DefaultHasher;
use std::collections::{HashMap, HashSet};
use std::hash::{Hash, Hasher};

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
pub struct Read {
    pub text: String,
    pub ids: Vec<ElementId>,
    pub truncated: bool,
    pub hash: u64,
    /// Every line of the full read (before diffing and the budget), for the next diff and mac_find.
    pub lines: Vec<(Option<ElementId>, String)>,
}

const TAIL: usize = 20;
pub const BUDGET_LINES: usize = 400;

fn role_word(n: &RawNode) -> Option<&'static str> {
    if n.secure {
        return Some("secure field");
    }
    Some(match (n.role.as_str(), n.subrole.as_deref()) {
        ("AXTextField", Some("AXSearchField")) => "search field",
        ("AXButton", _) => "button",
        ("AXTextField", _) => "text field",
        ("AXTextArea", _) => "text area",
        ("AXSearchField", _) => "search field",
        ("AXCheckBox", Some("AXSwitch")) => "switch",
        ("AXCheckBox", _) => "checkbox",
        ("AXRadioButton", Some("AXTabButton")) => "tab",
        ("AXRadioButton", _) => "radio button",
        ("AXPopUpButton", _) => "pop up button",
        ("AXComboBox", _) => "combo box",
        ("AXMenuItem", _) => "menu item",
        ("AXMenuBarItem", _) => "menu",
        ("AXMenuButton", _) => "menu button",
        ("AXLink", _) => "link",
        ("AXSlider", _) => "slider",
        ("AXIncrementor", _) => "stepper",
        ("AXDisclosureTriangle", _) => "disclosure",
        ("AXRow", _) => "row",
        ("AXColorWell", _) => "color well",
        ("AXDateField", _) => "date field",
        ("AXSegment", _) | ("AXSegmentedControl", _) => "segment",
        _ => return None,
    })
}

fn quote(s: &str) -> String {
    let one: String = s.split_whitespace().collect::<Vec<_>>().join(" ");
    let cut: String = one.chars().take(120).collect();
    format!("\"{}{}\"", cut.replace('"', "'"), if one.chars().count() > 120 { "…" } else { "" })
}

fn layer_heading(n: &RawNode) -> String {
    let word = match n.layer {
        Layer::Menu => "Menu",
        Layer::Popover => "Popover",
        Layer::Sheet => "Sheet",
        Layer::Dialog => "Dialog",
        Layer::Window => "Window",
    };
    if n.name.trim().is_empty() {
        format!("## {word}")
    } else {
        format!("## {word} {}", quote(&n.name))
    }
}

struct Ctx<'a> {
    map: &'a mut ElementMap,
    proc: &'a ProcId,
    window: WindowId,
    bounds: Option<Rect>,
    out: Vec<(Option<ElementId>, String)>,
}

fn offscreen(n: &RawNode, bounds: Option<Rect>) -> bool {
    match (n.frame, bounds) {
        (Some(f), Some(b)) => f.x + f.w <= b.x || f.y + f.h <= b.y || f.x >= b.x + b.w || f.y >= b.y + b.h,
        _ => false,
    }
}

fn line_for(cx: &mut Ctx, n: &RawNode, up: &[&RawNode], row: Option<&RawNode>) {
    let Some(word) = role_word(n) else { return };
    let id = cx.map.assign(n, cx.proc, cx.window, row);
    let mut s = format!("{id} {word}");
    let name = if n.role == "AXRow" { crate::elements::row_text(n) } else { n.name.trim().to_string() };
    if !name.is_empty() {
        s += &format!(" {}", quote(&name));
    } else if let Some(h) = n.help.as_deref().filter(|h| !h.trim().is_empty()) {
        s += &format!(" {}", quote(h));
    } else if let Some(a) = up.iter().rev().find(|a| !a.name.trim().is_empty() && a.role != "AXWindow") {
        s += &format!(" (in {})", quote(&a.name));
    }
    if !n.secure && n.role != "AXRow" {
        if let Some(v) = n.value.as_deref().filter(|v| !v.is_empty()) {
            s += &format!(" = {}", quote(v));
        }
    }
    let mut states = vec![];
    if !n.enabled {
        states.push("disabled");
    }
    if n.focused {
        states.push("focused");
    }
    if n.selected {
        states.push("selected");
    }
    if offscreen(n, cx.bounds) {
        states.push("offscreen");
    }
    if !states.is_empty() {
        s += &format!(" ({})", states.join(", "));
    }
    cx.out.push((Some(id), s));
}

/// Render `n`'s subtree, leaving out nested layers (they are rendered on their own, first).
fn body<'n>(cx: &mut Ctx, n: &'n RawNode, up: &mut Vec<&'n RawNode>, row: Option<&'n RawNode>, top: bool) {
    if !top && n.layer != Layer::Window {
        return;
    }
    if n.role == "AXRow" {
        line_for(cx, n, up, Some(n));
        // inside a row only real controls get their own line; its text is on the row line
        up.push(n);
        for c in &n.children {
            controls_only(cx, c, up, n);
        }
        up.pop();
        return;
    }
    if !top {
        if role_word(n).is_some() {
            line_for(cx, n, up, row);
        } else if n.role == "AXHeading" {
            let t = if n.name.trim().is_empty() { n.value.clone().unwrap_or_default() } else { n.name.clone() };
            if !t.trim().is_empty() {
                cx.out.push((None, format!("### {}", t.trim())));
            }
        } else if n.role == "AXStaticText" {
            let t = n.value.as_deref().filter(|v| !v.trim().is_empty()).unwrap_or(&n.name).trim().to_string();
            if !t.is_empty() && cx.out.last().map(|l| &l.1) != Some(&t) {
                cx.out.push((None, t));
            }
        }
    }
    up.push(n);
    for c in &n.children {
        body(cx, c, up, row, false);
    }
    up.pop();
}

fn controls_only<'n>(cx: &mut Ctx, n: &'n RawNode, up: &mut Vec<&'n RawNode>, row: &'n RawNode) {
    if role_word(n).is_some() && !matches!(n.role.as_str(), "AXCell" | "AXStaticText") {
        line_for(cx, n, up, Some(row));
    }
    up.push(n);
    for c in &n.children {
        controls_only(cx, c, up, row);
    }
    up.pop();
}

#[allow(clippy::too_many_arguments)]
pub fn render(map: &mut ElementMap, root: &RawNode, proc: &ProcId, window: WindowId, prev: Option<&Read>, full: bool, truncated: bool, budget_lines: usize) -> Read {
    let mut layers: Vec<&RawNode> = vec![];
    root.walk(&mut |n, _| {
        if n.layer != Layer::Window && !std::ptr::eq(n, root) {
            layers.push(n);
        }
    });
    layers.sort_by_key(|n| n.layer);
    let mut cx = Ctx { map, proc, window, bounds: root.frame, out: vec![] };
    for l in layers {
        cx.out.push((None, layer_heading(l)));
        body(&mut cx, l, &mut vec![], None, true);
    }
    cx.out.push((None, layer_heading(&RawNode { layer: Layer::Window, ..root.clone() })));
    body(&mut cx, root, &mut vec![], None, true);
    let all = cx.out;

    let mut h = DefaultHasher::new();
    all.iter().for_each(|l| l.1.hash(&mut h));
    let hash = h.finish();
    let ids: Vec<ElementId> = all.iter().filter_map(|l| l.0).collect();

    let mut shown: Vec<String> = match (prev, full) {
        (Some(p), false) => {
            let before: HashMap<ElementId, &String> = p.lines.iter().filter_map(|(i, s)| i.map(|i| (i, s))).collect();
            let old_text: HashSet<&String> = p.lines.iter().filter(|l| l.0.is_none()).map(|l| &l.1).collect();
            let mut v = vec![];
            let mut same = 0;
            for (id, s) in &all {
                match id {
                    Some(i) => match before.get(i) {
                        None => v.push(format!("*{s}")),
                        Some(b) if *b != s => v.push(s.clone()),
                        Some(_) => same += 1,
                    },
                    None if s.starts_with("## ") || !old_text.contains(s) => v.push(s.clone()),
                    None => {}
                }
            }
            if same > 0 {
                v.push(format!("({same} unchanged)"));
            }
            v
        }
        _ => {
            let before: HashSet<ElementId> = prev.map(|p| p.ids.iter().copied().collect()).unwrap_or_default();
            all.iter().map(|(id, s)| if prev.is_some() && id.is_some_and(|i| !before.contains(&i)) { format!("*{s}") } else { s.clone() }).collect()
        }
    };
    if shown.len() > budget_lines {
        let head = budget_lines - TAIL;
        let more = shown.len() - budget_lines;
        let tail = shown.split_off(shown.len() - TAIL);
        shown.truncate(head);
        shown.push(format!("… {more} more rows (mac_find to search)"));
        shown.extend(tail);
    }
    if truncated {
        shown.push("… (the app stopped answering; partial)".into());
    }
    Read { text: shown.join("\n"), ids, truncated, hash, lines: all }
}
