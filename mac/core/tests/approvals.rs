use deskauto_core::approvals::{ApprovalReq, ApprovalSettings, Approvals, Outcome, Source, Via, WAIT_LIMIT};
use deskauto_core::elements::{recheck, ElementMap, Recheck};
use deskauto_core::fakes::{FakeApp, FakePlatform};
use deskauto_core::guard::{Mode, RunCtx};
use deskauto_core::lines::render;
use deskauto_core::platform::*;
use deskauto_core::rules::IrrevKind;
use std::time::{Duration, Instant};

fn req(via: Via) -> ApprovalReq {
    ApprovalReq { id: 0, element: None, summary: "Sending this email".into(), detail: "to Team".into(), kind: IrrevKind::Send, via, bound: String::new() }
}

#[test]
fn countdown_approves_at_zero() {
    let mut a = Approvals::default();
    let t = Instant::now();
    let id = a.request(req(Via::Countdown { secs: 5 }), t);
    assert_eq!(a.poll(id, t + Duration::from_millis(4900)), None);
    assert_eq!(a.poll(id, t + Duration::from_secs(5)), Some(Outcome::Approved));
}
#[test]
fn cancel_beats_zero() {
    let mut a = Approvals::default();
    let t = Instant::now();
    let id = a.request(req(Via::Countdown { secs: 5 }), t);
    a.answer(id, false, Source::Countdown).unwrap();
    assert_eq!(a.poll(id, t + Duration::from_secs(6)), Some(Outcome::Cancelled));
}
#[test]
fn unattended_never_countdown() {
    let s = ApprovalSettings::default();
    let mut c = RunCtx { mode: Mode::Background, ..Default::default() };
    assert!(matches!(Approvals::via_for(IrrevKind::Send, &s, &c), Via::Countdown { secs: 5 }));
    c.unattended = true;
    assert_eq!(Approvals::via_for(IrrevKind::Send, &s, &c), Via::Chat);
    let linked = ApprovalSettings { linked: true, ..Default::default() };
    assert_eq!(Approvals::via_for(IrrevKind::Send, &linked, &c), Via::Phone);
    c.unattended = false;
    c.mcp = true;
    assert_eq!(Approvals::via_for(IrrevKind::Send, &linked, &c), Via::Phone);
}
#[test]
fn loop_tool_cannot_answer() {
    let mut a = Approvals::default();
    let id = a.request(req(Via::Chat), Instant::now());
    assert!(a.answer(id, true, Source::LoopTool).is_err());
    assert_eq!(a.poll(id, Instant::now()), None);
}
#[test]
fn no_answer_means_no() {
    let mut a = Approvals::default();
    let t = Instant::now();
    let id = a.request(req(Via::Phone), t);
    assert_eq!(a.poll(id, t + WAIT_LIMIT - Duration::from_secs(1)), None);
    assert_eq!(a.poll(id, t + WAIT_LIMIT), Some(Outcome::TimedOut));
    assert!(!Outcome::TimedOut.is_yes());
}
#[test]
fn countdown_secs_clamped_3_to_10() {
    let c = RunCtx::default();
    for (set, want) in [(1u8, 3u8), (5, 5), (30, 10)] {
        let s = ApprovalSettings { countdown_secs: set, ..Default::default() };
        assert_eq!(Approvals::via_for(IrrevKind::Delete, &s, &c), Via::Countdown { secs: want });
    }
}
#[test]
fn late_approval_rechecks_and_refuses() {
    let w = WindowId(7);
    let proc = ProcId { pid: 42, started: 1 };
    let a1 = RawNode::new(Handle(1), "AXWindow", "Mail").with_children(vec![RawNode::new(Handle(2), "AXButton", "Send")]);
    let a2 = RawNode::new(Handle(1), "AXWindow", "Mail").with_children(vec![RawNode::new(Handle(2), "AXButton", "Send Later")]);
    let p = FakePlatform::new(vec![FakeApp::new(proc, "com.apple.mail", "Mail", w, vec![a1, a2])]);
    let mut map = ElementMap::default();
    let (t, _) = p.tree(w, Duration::from_secs(1)).unwrap();
    let r = render(&mut map, &t, &proc, w, None, true, false, 400);
    let id = r.ids[0];
    let mut a = Approvals::default();
    let rid = a.request(ApprovalReq { element: Some(id), ..req(Via::Phone) }, Instant::now());
    p.show(w, 1); // minutes later the window changed
    a.answer(rid, true, Source::Server).unwrap();
    assert_eq!(a.poll(rid, Instant::now()), Some(Outcome::Approved));
    assert!(matches!(recheck(&p, &map, a.get(rid).unwrap().element.unwrap()), Recheck::Refused { .. }));
}
