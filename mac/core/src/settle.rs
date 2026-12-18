//! Confirming the result (spec 9.5): settle = changed and then stable across two samples; "no change" after a few
//! quiet samples. The change is described in words for the trace and the model. The repeat guard stops a run that
//! keeps doing the same thing to no effect, and "done" must be earned.

use crate::platform::{Layer, Platform, RawNode, WindowId};
use std::collections::hash_map::DefaultHasher;
use std::collections::HashMap;
use std::hash::{Hash, Hasher};
use std::time::{Duration, Instant};

#[derive(Clone, Copy, Debug)]
pub struct SettleOpts {
    pub interval: Duration,
    pub max: Duration,
    /// Samples equal to the state before the action, after which it counts as "no change".
    pub quiet_samples: u32,
}

impl Default for SettleOpts {
    fn default() -> Self {
        SettleOpts { interval: Duration::from_millis(120), max: Duration::from_secs(3), quiet_samples: 3 }
    }
}

#[derive(Clone, Debug)]
pub struct Settle {
    pub changed: bool,
    pub stable: bool,
    pub change: Option<String>,
    pub samples: u32,
    pub after: Option<RawNode>,
    pub ms: u32,
}

/// A hash of what is on screen: roles, names, values, states, layers and positions.
pub fn tree_hash(n: &RawNode) -> u64 {
    let mut h = DefaultHasher::new();
    fn go(n: &RawNode, h: &mut DefaultHasher) {
        (&n.role, &n.name, &n.value, n.enabled, n.selected, n.focused, n.layer).hash(h);
        if let Some(f) = n.frame {
            ((f.x as i64), (f.y as i64), (f.w as i64), (f.h as i64)).hash(h);
        }
        n.children.len().hash(h);
        n.children.iter().for_each(|c| go(c, h));
    }
    go(n, &mut h);
    h.finish()
}

fn layer_word(l: Layer) -> &'static str {
    match l {
        Layer::Menu => "menu",
        Layer::Popover => "popover",
        Layer::Sheet => "sheet",
        Layer::Dialog => "dialog",
        Layer::Window => "window",
    }
}

fn layers(n: &RawNode) -> Vec<(Layer, String)> {
    let mut v = vec![];
    n.walk(&mut |x, _| {
        if x.layer != Layer::Window {
            v.push((x.layer, x.name.clone()));
        }
    });
    v
}

fn items(n: &RawNode) -> HashMap<(String, String, Option<String>), i32> {
    let mut m = HashMap::new();
    n.walk(&mut |x, _| *m.entry((x.role.clone(), x.name.clone(), x.value.clone())).or_insert(0) += 1);
    m
}

/// The change in a few words: a sheet or dialog opening or closing, the window's new title, or how many items changed.
pub fn describe(before: &RawNode, after: &RawNode) -> String {
    let (lb, la) = (layers(before), layers(after));
    let mut said = vec![];
    for (l, name) in la.iter().filter(|x| !lb.contains(x)) {
        said.push(format!("{} \"{}\" opened", layer_word(*l), name));
    }
    for (l, name) in lb.iter().filter(|x| !la.contains(x)) {
        said.push(format!("{} \"{}\" closed", layer_word(*l), name));
    }
    if before.name != after.name {
        said.push(format!("window is now \"{}\"", after.name));
    }
    if !said.is_empty() {
        return said.join(", ");
    }
    let (ib, ia) = (items(before), items(after));
    let added: i32 = ia.iter().map(|(k, n)| (n - ib.get(k).copied().unwrap_or(0)).max(0)).sum();
    let removed: i32 = ib.iter().map(|(k, n)| (n - ia.get(k).copied().unwrap_or(0)).max(0)).sum();
    match added.max(removed) {
        0 => "layout changed".into(),
        1 => "1 item changed".into(),
        n => format!("{n} items changed"),
    }
}

/// Sample the window until it changed and then held still, or stayed as it was for `quiet_samples`.
pub fn settle(p: &dyn Platform, w: WindowId, before: &RawNode, o: SettleOpts) -> Settle {
    let t0 = Instant::now();
    let before_hash = tree_hash(before);
    let mut prev_hash = before_hash;
    let mut changed = false;
    let mut samples = 0;
    let mut after: Option<RawNode> = None;
    let mut stable = false;
    while t0.elapsed() < o.max {
        if !o.interval.is_zero() {
            std::thread::sleep(o.interval);
        }
        let Ok((t, _)) = p.tree(w, Duration::from_millis(800)) else { break };
        samples += 1;
        let h = tree_hash(&t);
        let same_as_prev = h == prev_hash;
        changed |= h != before_hash;
        prev_hash = h;
        after = Some(t);
        if changed && same_as_prev {
            stable = true;
            break;
        }
        if !changed && samples >= o.quiet_samples {
            stable = true;
            break;
        }
    }
    let change = Some(match (&after, changed) {
        (Some(a), true) => describe(before, a),
        _ => "no change".into(),
    });
    Settle { changed, stable, change, samples, after, ms: t0.elapsed().as_millis() as u32 }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum RepeatSignal {
    Ok,
    Warn,
    Stuck,
}

/// The same action twice with no change warns; a third time stops the run as "stuck".
#[derive(Default)]
pub struct RepeatGuard {
    misses: HashMap<String, u32>,
}

impl RepeatGuard {
    pub fn note(&mut self, action_key: &str, changed: bool) -> RepeatSignal {
        if changed {
            self.misses.remove(action_key);
            return RepeatSignal::Ok;
        }
        let n = self.misses.entry(action_key.to_string()).or_insert(0);
        *n += 1;
        match *n {
            1 => RepeatSignal::Ok,
            2 => RepeatSignal::Warn,
            _ => RepeatSignal::Stuck,
        }
    }
}

/// "Done" must be earned: refused right after an action that changed nothing, and when the decider said the
/// expected result is not there.
pub fn done_allowed(last_changed: Option<bool>, decided: Option<bool>) -> Result<(), String> {
    if last_changed == Some(false) {
        return Err("The last action changed nothing: check the screen before saying it is done.".into());
    }
    if decided == Some(false) {
        return Err("The expected result is not on screen yet.".into());
    }
    Ok(())
}
