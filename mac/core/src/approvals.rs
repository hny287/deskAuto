//! Approvals for irreversible actions (spec 4.3, 10). Pending approvals live here, in Rust; only the countdown HUD,
//! the chat window, the dialog and the server may answer (never the loop's own tools). An approval is bound to the
//! exact element and is re-checked after it arrives. Unattended, remote and AI-app tasks never use the countdown,
//! and no answer within the wait limit means no.

use crate::elements::ElementId;
use crate::guard::RunCtx;
use crate::rules::IrrevKind;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::time::{Duration, Instant};

pub const WAIT_LIMIT: Duration = Duration::from_secs(600);
pub const COUNTDOWN_DEFAULT: u8 = 5;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Via {
    Countdown { secs: u8 },
    Chat,
    Dialog,
    Phone,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct ApprovalReq {
    pub id: u64,
    pub element: Option<ElementId>,
    /// "Sending this email"
    pub summary: String,
    /// "to Team (6 people) · with Q4 planning.pdf"
    pub detail: String,
    pub kind: IrrevKind,
    pub via: Via,
    /// The exact action and the window it was asked on: a later "yes" applies only if these are unchanged.
    #[serde(default)]
    pub bound: String,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Outcome {
    Approved,
    Cancelled,
    TimedOut,
}

impl Outcome {
    pub fn is_yes(self) -> bool {
        self == Outcome::Approved
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub enum Source {
    Countdown,
    Chat,
    Dialog,
    Server,
    /// The agent loop: never allowed to answer.
    LoopTool,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Choice {
    Countdown,
    Chat,
    Dialog,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct ApprovalSettings {
    pub countdown_secs: u8,
    /// How each kind is approved when someone is at the Mac; missing kinds use the countdown.
    pub per_kind: HashMap<IrrevKind, Choice>,
    /// Linked to a DeskAuto server: unattended approvals go to the phone.
    pub linked: bool,
}

impl Default for ApprovalSettings {
    fn default() -> Self {
        ApprovalSettings { countdown_secs: COUNTDOWN_DEFAULT, per_kind: HashMap::new(), linked: false }
    }
}

struct Pending {
    req: ApprovalReq,
    at: Instant,
    answer: Option<bool>,
}

#[derive(Default)]
pub struct Approvals {
    next: u64,
    pending: HashMap<u64, Pending>,
}

impl Approvals {
    pub fn via_for(kind: IrrevKind, s: &ApprovalSettings, ctx: &RunCtx) -> Via {
        if ctx.unattended || ctx.remote || ctx.mcp {
            return if s.linked { Via::Phone } else { Via::Chat };
        }
        match s.per_kind.get(&kind).copied().unwrap_or(Choice::Countdown) {
            Choice::Countdown => Via::Countdown { secs: s.countdown_secs.clamp(3, 10) },
            Choice::Chat => Via::Chat,
            Choice::Dialog => Via::Dialog,
        }
    }

    pub fn request(&mut self, mut r: ApprovalReq, at: Instant) -> u64 {
        self.next += 1;
        r.id = self.next;
        self.pending.insert(self.next, Pending { req: r, at, answer: None });
        self.next
    }

    pub fn answer(&mut self, id: u64, yes: bool, source: Source) -> Result<(), String> {
        if source == Source::LoopTool {
            return Err("Only you can approve this, on screen, in the chat or on your phone.".into());
        }
        let p = self.pending.get_mut(&id).ok_or("That approval is no longer waiting.")?;
        if matches!(p.req.via, Via::Countdown { .. }) && source == Source::Server {
            return Err("A countdown is answered on this Mac.".into());
        }
        p.answer.get_or_insert(yes);
        Ok(())
    }

    /// The outcome once there is one: an answer, the countdown reaching 0, or the wait limit passing.
    pub fn poll(&self, id: u64, at: Instant) -> Option<Outcome> {
        let p = self.pending.get(&id)?;
        if let Some(yes) = p.answer {
            return Some(if yes { Outcome::Approved } else { Outcome::Cancelled });
        }
        let waited = at.saturating_duration_since(p.at);
        match p.req.via {
            Via::Countdown { secs } if waited >= Duration::from_secs(secs as u64) => Some(Outcome::Approved),
            Via::Countdown { .. } => None,
            _ if waited >= WAIT_LIMIT => Some(Outcome::TimedOut),
            _ => None,
        }
    }

    pub fn get(&self, id: u64) -> Option<&ApprovalReq> {
        self.pending.get(&id).map(|p| &p.req)
    }

    pub fn finish(&mut self, id: u64) -> Option<ApprovalReq> {
        self.pending.remove(&id).map(|p| p.req)
    }

    pub fn waiting(&self) -> Vec<&ApprovalReq> {
        self.pending.values().filter(|p| p.answer.is_none()).map(|p| &p.req).collect()
    }
}
