//! The user-input guard (spec 9.3): the user can always take over. Our own events are tagged and ignored. In Drive,
//! 3 untagged pointer moves within 250 ms or any key or click pause the run; in Background, only input that goes to the
//! target app does; Show me and Ask-before-each-step never pause. Esc twice within 1 s stops, in every mode.
//! No approval can be given by input while we are posting, plus 0.3 s.

use crate::guard::Mode;
use crate::platform::Pid;
use std::collections::VecDeque;
use std::time::{Duration, Instant};

pub const ESC: u16 = 53;
pub const TAKEOVER_MOVES: usize = 3;
pub const TAKEOVER_WINDOW: Duration = Duration::from_millis(250);
pub const ESC_TWICE: Duration = Duration::from_secs(1);
pub const APPROVAL_QUIET: Duration = Duration::from_millis(300);
/// Command, shift, caps lock, option, control (left and right) and fn: modifier-only key events.
const MODIFIER_KEYS: std::ops::RangeInclusive<u16> = 54..=63;

#[derive(Clone, Debug, PartialEq)]
pub enum UserInput {
    Move { at: (f64, f64), tagged: bool },
    Key { code: u16, flags: u64, tagged: bool, window_proc: Option<Pid> },
    Click { tagged: bool, window_proc: Option<Pid> },
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum InputSignal {
    None,
    Pause,
    Stop,
}

pub struct InputGuard {
    mode: Mode,
    target: Pid,
    moves: VecDeque<Instant>,
    last_esc: Option<Instant>,
    posting_until: Option<Instant>,
}

impl InputGuard {
    pub fn new(mode: Mode, target: Pid) -> Self {
        InputGuard { mode, target, moves: VecDeque::new(), last_esc: None, posting_until: None }
    }

    pub fn set_mode(&mut self, mode: Mode) {
        self.mode = mode;
    }

    pub fn feed(&mut self, e: UserInput, at: Instant) -> InputSignal {
        let pauses = matches!(self.mode, Mode::Drive | Mode::Background);
        match e {
            UserInput::Move { tagged: true, .. } | UserInput::Key { tagged: true, .. } | UserInput::Click { tagged: true, .. } => InputSignal::None,
            UserInput::Key { code: ESC, .. } => {
                let twice = self.last_esc.is_some_and(|t| at.saturating_duration_since(t) <= ESC_TWICE);
                self.last_esc = if twice { None } else { Some(at) };
                if twice {
                    InputSignal::Stop
                } else {
                    InputSignal::None
                }
            }
            UserInput::Key { code, .. } if MODIFIER_KEYS.contains(&code) => InputSignal::None,
            UserInput::Key { window_proc, .. } | UserInput::Click { window_proc, .. } => match self.mode {
                Mode::Drive => InputSignal::Pause,
                Mode::Background if window_proc == Some(self.target) => InputSignal::Pause,
                _ => InputSignal::None,
            },
            UserInput::Move { .. } if self.mode == Mode::Drive && pauses => {
                self.moves.push_back(at);
                while self.moves.front().is_some_and(|t| at.saturating_duration_since(*t) > TAKEOVER_WINDOW) {
                    self.moves.pop_front();
                }
                if self.moves.len() >= TAKEOVER_MOVES {
                    self.moves.clear();
                    InputSignal::Pause
                } else {
                    InputSignal::None
                }
            }
            UserInput::Move { .. } => InputSignal::None,
        }
    }

    /// We are posting events until `until` (set again with the real end when the tool finishes).
    pub fn posting(&mut self, until: Instant) {
        self.posting_until = Some(until);
    }

    pub fn approvals_blocked(&self, at: Instant) -> bool {
        self.posting_until.is_some_and(|u| at < u + APPROVAL_QUIET)
    }
}
