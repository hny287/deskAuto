//! A scripted Mac for tests: apps with windows whose trees advance when scripted elements are pressed, a log of
//! everything DeskAuto did, a manual clock, a hang switch and a clipboard.

use crate::platform::*;
use std::collections::{HashMap, HashSet};
use std::sync::Mutex;
use std::time::{Duration, Instant};

#[derive(Clone, Debug, PartialEq)]
pub enum Logged {
    Perform(Handle, AxAction),
    SetValue(Handle, String),
    SetSelected(Handle, String),
    Post(Posted, Option<ProcId>),
    Clipboard { transient: bool },
    ReleaseHeld,
    ManualAx(ProcId),
    Open(OpenWhat),
    Run(String, Vec<String>),
}

#[derive(Clone, Debug)]
pub struct FakeApp {
    pub info: AppInfo,
    pub window: WindowInfo,
    pub trees: Vec<RawNode>,
    pub menu: Option<RawNode>,
    on_press: HashMap<Handle, usize>,
}

impl FakeApp {
    pub fn new(proc: ProcId, bundle: &str, name: &str, window: WindowId, trees: Vec<RawNode>) -> Self {
        let title = trees.first().map(|t| t.name.clone()).unwrap_or_default();
        FakeApp {
            info: AppInfo { proc, bundle: bundle.into(), name: name.into(), version: "1.0".into(), front: false },
            window: WindowInfo { id: window, proc, title, frame: Rect { x: 0.0, y: 0.0, w: 1200.0, h: 800.0 }, minimized: false, on_screen: true },
            trees,
            menu: None,
            on_press: HashMap::new(),
        }
    }
    /// Pressing `h` moves the window to tree number `next`.
    pub fn on_press(mut self, h: Handle, next: usize) -> Self {
        self.on_press.insert(h, next);
        self
    }
    pub fn with_menu(mut self, m: RawNode) -> Self {
        self.menu = Some(m);
        self
    }
    pub fn version(mut self, v: &str) -> Self {
        self.info.version = v.into();
        self
    }
}

struct State {
    apps: Vec<FakeApp>,
    at: Vec<usize>,
    log: Vec<Logged>,
    invalid: HashSet<Handle>,
    hang: bool,
    offset: Duration,
    clip: Clip,
    secure: bool,
    last_used: Option<WindowId>,
    own_pid: Pid,
    shot_hash: u64,
    fail_post: bool,
    /// Per window: tree indexes the next reads show, one per read (an app still animating).
    script: HashMap<WindowId, Vec<usize>>,
    run_out: RunOutput,
    on_open: Option<(OpenWhat, usize)>,
}

pub struct FakePlatform {
    s: Mutex<State>,
    base: Instant,
}

impl FakePlatform {
    pub fn new(apps: Vec<FakeApp>) -> Self {
        let last_used = apps.first().map(|a| a.window.id);
        let at = vec![0; apps.len()];
        FakePlatform {
            s: Mutex::new(State {
                apps,
                at,
                log: vec![],
                invalid: HashSet::new(),
                hang: false,
                offset: Duration::ZERO,
                clip: Clip::default(),
                secure: false,
                last_used,
                own_pid: 1,
                shot_hash: 0,
                fail_post: false,
                script: HashMap::new(),
                run_out: RunOutput::default(),
                on_open: None,
            }),
            base: Instant::now(),
        }
    }
    pub fn log(&self) -> Vec<Logged> {
        self.s.lock().unwrap().log.clone()
    }
    pub fn clear_log(&self) {
        self.s.lock().unwrap().log.clear();
    }
    pub fn hang(&self, on: bool) {
        self.s.lock().unwrap().hang = on;
    }
    pub fn invalidate(&self, h: Handle) {
        self.s.lock().unwrap().invalid.insert(h);
    }
    pub fn advance(&self, ms: u64) {
        self.s.lock().unwrap().offset += Duration::from_millis(ms);
    }
    pub fn set_secure_input(&self, on: bool) {
        self.s.lock().unwrap().secure = on;
    }
    pub fn set_own_pid(&self, pid: Pid) {
        self.s.lock().unwrap().own_pid = pid;
    }
    pub fn set_shot_hash(&self, h: u64) {
        self.s.lock().unwrap().shot_hash = h;
    }
    pub fn set_clip(&self, c: Clip) {
        self.s.lock().unwrap().clip = c;
    }
    pub fn fail_posts(&self, on: bool) {
        self.s.lock().unwrap().fail_post = on;
    }
    /// Move a window to another tree (the app changed by itself).
    pub fn show(&self, w: WindowId, tree: usize) {
        let mut s = self.s.lock().unwrap();
        if let Some(i) = s.apps.iter().position(|a| a.window.id == w) {
            s.at[i] = tree;
        }
    }
    /// The next reads of `w` show these trees, one per read; the last one stays.
    pub fn script_reads(&self, w: WindowId, trees: Vec<usize>) {
        self.s.lock().unwrap().script.insert(w, trees);
    }
    pub fn set_run_output(&self, o: RunOutput) {
        self.s.lock().unwrap().run_out = o;
    }
    /// Opening `what` brings app number `app` to the front.
    pub fn on_open(&self, what: OpenWhat, app: usize) {
        self.s.lock().unwrap().on_open = Some((what, app));
    }
    /// Change a window's frame (the user moved it).
    pub fn move_window(&self, w: WindowId, frame: Rect) {
        let mut s = self.s.lock().unwrap();
        if let Some(a) = s.apps.iter_mut().find(|a| a.window.id == w) {
            a.window.frame = frame;
        }
    }
    /// Replace an app's process (it relaunched: same pid, new start time).
    pub fn relaunch(&self, w: WindowId) {
        let mut s = self.s.lock().unwrap();
        if let Some(a) = s.apps.iter_mut().find(|a| a.window.id == w) {
            a.info.proc.started += 1;
            a.window.proc = a.info.proc;
        }
    }
    fn current(s: &State, i: usize) -> &RawNode {
        &s.apps[i].trees[s.at[i]]
    }
    fn locate(s: &State, h: Handle) -> Option<usize> {
        (0..s.apps.len()).find(|&i| Self::current(s, i).find(h).is_some() || s.apps[i].menu.as_ref().is_some_and(|m| m.find(h).is_some()))
    }
}

impl Platform for FakePlatform {
    fn apps(&self) -> Result<Vec<AppInfo>> {
        Ok(self.s.lock().unwrap().apps.iter().map(|a| a.info.clone()).collect())
    }
    fn windows(&self) -> Result<Vec<WindowInfo>> {
        Ok(self.s.lock().unwrap().apps.iter().map(|a| a.window.clone()).collect())
    }
    fn last_used_window(&self) -> Option<WindowId> {
        self.s.lock().unwrap().last_used
    }
    fn own_pid(&self) -> Pid {
        self.s.lock().unwrap().own_pid
    }
    fn tree(&self, w: WindowId, _budget: Duration) -> Result<(RawNode, bool)> {
        let mut s = self.s.lock().unwrap();
        let i = s.apps.iter().position(|a| a.window.id == w).ok_or(PlatformError::Invalid)?;
        if let Some(q) = s.script.get_mut(&w) {
            if !q.is_empty() {
                let next = if q.len() > 1 { q.remove(0) } else { q[0] };
                s.at[i] = next;
            }
        }
        let t = Self::current(&s, i).clone();
        if s.hang {
            return Ok((t.with_children(vec![]), true));
        }
        Ok((t, false))
    }
    fn refresh(&self, h: &Handle) -> Result<Option<RawNode>> {
        let s = self.s.lock().unwrap();
        if s.hang {
            return Err(PlatformError::Timeout);
        }
        if s.invalid.contains(h) {
            return Ok(None);
        }
        Ok(Self::locate(&s, *h).and_then(|i| {
            Self::current(&s, i).find(*h).or_else(|| s.apps[i].menu.as_ref().and_then(|m| m.find(*h))).cloned()
        }))
    }
    fn perform(&self, h: &Handle, a: AxAction) -> Result<()> {
        let mut s = self.s.lock().unwrap();
        if s.hang {
            return Err(PlatformError::Timeout);
        }
        s.log.push(Logged::Perform(*h, a));
        if a == AxAction::Press {
            if let Some(i) = Self::locate(&s, *h) {
                if let Some(&next) = s.apps[i].on_press.get(h) {
                    s.at[i] = next;
                }
            }
        }
        Ok(())
    }
    fn set_value(&self, h: &Handle, v: &str) -> Result<()> {
        let mut s = self.s.lock().unwrap();
        s.log.push(Logged::SetValue(*h, v.into()));
        if let Some(i) = Self::locate(&s, *h) {
            let at = s.at[i];
            if let Some(n) = s.apps[i].trees[at].find_mut(*h) {
                n.value = Some(v.into());
            }
        }
        Ok(())
    }
    fn set_selected_text(&self, h: &Handle, v: &str) -> Result<()> {
        let mut s = self.s.lock().unwrap();
        s.log.push(Logged::SetSelected(*h, v.into()));
        if let Some(i) = Self::locate(&s, *h) {
            let at = s.at[i];
            if let Some(n) = s.apps[i].trees[at].find_mut(*h) {
                n.value = Some(format!("{}{}", n.value.clone().unwrap_or_default(), v));
            }
        }
        Ok(())
    }
    fn element_at(&self, p: (f64, f64)) -> Result<Option<(ProcId, WindowId, RawNode)>> {
        let s = self.s.lock().unwrap();
        for (i, a) in s.apps.iter().enumerate() {
            let mut best: Option<&RawNode> = None;
            Self::current(&s, i).walk(&mut |n, _| {
                if n.frame.is_some_and(|f| f.contains(p)) {
                    best = Some(n);
                }
            });
            if let Some(n) = best {
                return Ok(Some((a.info.proc, a.window.id, n.clone())));
            }
        }
        Ok(None)
    }
    fn menu_bar(&self, proc: &ProcId, _budget: Duration) -> Result<RawNode> {
        let s = self.s.lock().unwrap();
        s.apps.iter().find(|a| a.info.proc == *proc).and_then(|a| a.menu.clone()).ok_or(PlatformError::Invalid)
    }
    fn post(&self, e: Posted, background_to: Option<ProcId>) -> Result<()> {
        let mut s = self.s.lock().unwrap();
        if s.fail_post {
            return Err(PlatformError::Other("posting failed".into()));
        }
        s.log.push(Logged::Post(e, background_to));
        Ok(())
    }
    fn release_held(&self) {
        self.s.lock().unwrap().log.push(Logged::ReleaseHeld);
    }
    fn clipboard(&self) -> Clip {
        self.s.lock().unwrap().clip.clone()
    }
    fn set_clipboard(&self, c: &Clip, transient: bool) {
        let mut s = self.s.lock().unwrap();
        s.clip = c.clone();
        s.log.push(Logged::Clipboard { transient });
    }
    fn screenshot(&self, target: ShotTarget, max: (u32, u32), _mask: &[Rect]) -> Result<Shot> {
        let s = self.s.lock().unwrap();
        if s.secure {
            return Err(PlatformError::Denied("Secure Input is on: no screenshots".into()));
        }
        let frame = match target {
            ShotTarget::Window(w) | ShotTarget::Region(w, _) => s.apps.iter().find(|a| a.window.id == w).map(|a| a.window.frame),
            ShotTarget::Display(_) => None,
        };
        Ok(Shot { png: vec![0x89, b'P', b'N', b'G'], w: max.0, h: max.1, window_frame: frame, hash: s.shot_hash })
    }
    fn secure_input(&self) -> bool {
        self.s.lock().unwrap().secure
    }
    fn set_manual_accessibility(&self, proc: &ProcId) -> Result<()> {
        self.s.lock().unwrap().log.push(Logged::ManualAx(*proc));
        Ok(())
    }
    fn open(&self, what: &OpenWhat) -> Result<()> {
        let mut s = self.s.lock().unwrap();
        s.log.push(Logged::Open(what.clone()));
        if let Some((w, i)) = s.on_open.clone() {
            if &w == what {
                for (j, a) in s.apps.iter_mut().enumerate() {
                    a.info.front = j == i;
                }
            }
        }
        Ok(())
    }
    fn run(&self, program: &str, args: &[String], _timeout: Duration) -> Result<RunOutput> {
        let mut s = self.s.lock().unwrap();
        s.log.push(Logged::Run(program.into(), args.to_vec()));
        Ok(s.run_out.clone())
    }
    fn now(&self) -> Instant {
        self.base + self.s.lock().unwrap().offset
    }
}
