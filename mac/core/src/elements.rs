//! Element ids and the re-check (spec 9.2). One map per session: ids are monotonic and never reused; the same
//! element (same handle, same identity) keeps its id across reads, so plans stay pinned to it. Before any action the
//! element is re-read and must still be what the agent saw: same process, role and name, and for cells, rows and
//! static text the same value and row text.

use crate::platform::*;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fmt;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, PartialOrd, Ord, Serialize, Deserialize)]
pub struct ElementId(pub u64);

impl fmt::Display for ElementId {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "[{}]", self.0)
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Identity {
    pub role: String,
    pub name: String,
    /// Part of identity only where it says which item this is (cells, rows, static text), never for editable text.
    pub value: Option<String>,
    pub row_text: Option<String>,
    pub proc: ProcId,
    pub window: WindowId,
}

#[derive(Clone, Debug)]
pub struct Entry {
    pub handle: Handle,
    pub ident: Identity,
    /// The row the element sits in, re-read at the re-check to compare its text.
    pub row: Option<Handle>,
}

#[derive(Default, Debug)]
pub struct ElementMap {
    next: u64,
    by_id: HashMap<ElementId, Entry>,
    by_handle: HashMap<Handle, ElementId>,
}

/// Roles whose value says which item this is.
const VALUE_IS_IDENTITY: [&str; 3] = ["AXCell", "AXRow", "AXStaticText"];

pub fn identity_value(n: &RawNode) -> Option<String> {
    if n.editable || n.secure || !VALUE_IS_IDENTITY.contains(&n.role.as_str()) {
        return None;
    }
    n.value.clone()
}

/// The visible text of a row: its descendants' names and values, joined.
pub fn row_text(row: &RawNode) -> String {
    let mut parts: Vec<String> = vec![];
    row.walk(&mut |n, _| {
        if n.secure {
            return;
        }
        for t in [Some(&n.name), n.value.as_ref()].into_iter().flatten() {
            let t = t.trim();
            if !t.is_empty() && parts.last().map(|p| p.as_str()) != Some(t) {
                parts.push(t.to_string());
            }
        }
    });
    parts.join(" | ")
}

impl ElementMap {
    pub fn assign(&mut self, n: &RawNode, proc: &ProcId, window: WindowId, row: Option<&RawNode>) -> ElementId {
        let ident = Identity {
            role: n.role.clone(),
            name: n.name.clone(),
            value: identity_value(n),
            row_text: row.map(row_text),
            proc: *proc,
            window,
        };
        if let Some(id) = self.by_handle.get(&n.handle) {
            if self.by_id.get(id).is_some_and(|e| e.ident == ident) {
                return *id;
            }
        }
        self.next += 1;
        let id = ElementId(self.next);
        self.by_id.insert(id, Entry { handle: n.handle, ident, row: row.map(|r| r.handle) });
        self.by_handle.insert(n.handle, id);
        id
    }
    /// The id an element got in a read, if any.
    pub fn id_of(&self, h: Handle) -> Option<ElementId> {
        self.by_handle.get(&h).copied().filter(|id| self.by_id.contains_key(id))
    }
    pub fn get(&self, id: ElementId) -> Option<&Entry> {
        self.by_id.get(&id)
    }
    /// After a pause (the user took over) every id is dropped; later reads get new ones.
    pub fn invalidate_all(&mut self) {
        self.by_id.clear();
        self.by_handle.clear();
    }
}

#[derive(Debug)]
pub enum Recheck {
    Ok(RawNode),
    Refused { reason: String },
}

fn refused(id: ElementId, why: impl Into<String>) -> Recheck {
    Recheck::Refused { reason: format!("{id} {}", why.into()) }
}

pub fn recheck(p: &dyn Platform, map: &ElementMap, id: ElementId) -> Recheck {
    let Some(e) = map.get(id) else {
        return refused(id, "is not from a current read: read the window again");
    };
    let i = &e.ident;
    match p.windows() {
        Ok(ws) => match ws.iter().find(|w| w.id == i.window) {
            None => return refused(id, "is gone: its window closed"),
            Some(w) if w.proc != i.proc => return refused(id, "is gone: the app restarted"),
            _ => {}
        },
        Err(err) => return refused(id, format!("could not be checked: {err}")),
    }
    let now = match p.refresh(&e.handle) {
        Ok(Some(n)) => n,
        Ok(None) => return refused(id, "is no longer on screen"),
        Err(PlatformError::Timeout) => return refused(id, "could not be checked: the app did not answer"),
        Err(err) => return refused(id, format!("could not be checked: {err}")),
    };
    if now.role != i.role {
        return refused(id, format!("is now a {} (was a {})", now.role, i.role));
    }
    if now.name != i.name {
        return refused(id, format!("is now \"{}\" (was \"{}\")", now.name, i.name));
    }
    if identity_value(&now) != i.value {
        return refused(id, format!("now reads \"{}\" (was \"{}\")", now.value.unwrap_or_default(), i.value.clone().unwrap_or_default()));
    }
    if let (Some(row), Some(was)) = (e.row, &i.row_text) {
        match p.refresh(&row) {
            Ok(Some(r)) => {
                let t = row_text(&r);
                if &t != was {
                    return refused(id, format!("is in a row that now reads \"{t}\" (was \"{was}\")"));
                }
            }
            _ => return refused(id, "is in a row that is no longer on screen"),
        }
    }
    Recheck::Ok(now)
}
