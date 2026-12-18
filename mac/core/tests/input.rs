use deskauto_core::guard::Mode;
use deskauto_core::input::{InputGuard, InputSignal, UserInput, ESC};
use std::time::{Duration, Instant};

const TARGET: i32 = 42;
fn ms(t: Instant, n: u64) -> Instant {
    t + Duration::from_millis(n)
}
fn mv(tagged: bool) -> UserInput {
    UserInput::Move { at: (1.0, 1.0), tagged }
}
fn key(code: u16, proc: Option<i32>) -> UserInput {
    UserInput::Key { code, flags: 0, tagged: false, window_proc: proc }
}

#[test]
fn own_events_ignored() {
    let mut g = InputGuard::new(Mode::Drive, TARGET);
    let t = Instant::now();
    for i in 0..10 {
        assert_eq!(g.feed(mv(true), ms(t, i)), InputSignal::None);
    }
    assert_eq!(g.feed(UserInput::Key { code: 0, flags: 0, tagged: true, window_proc: Some(TARGET) }, t), InputSignal::None);
    assert_eq!(g.feed(UserInput::Click { tagged: true, window_proc: Some(TARGET) }, t), InputSignal::None);
}
#[test]
fn three_moves_in_250ms_pause() {
    let mut g = InputGuard::new(Mode::Drive, TARGET);
    let t = Instant::now();
    assert_eq!(g.feed(mv(false), t), InputSignal::None);
    assert_eq!(g.feed(mv(false), ms(t, 100)), InputSignal::None);
    assert_eq!(g.feed(mv(false), ms(t, 200)), InputSignal::Pause);
}
#[test]
fn two_moves_do_not_pause() {
    let mut g = InputGuard::new(Mode::Drive, TARGET);
    let t = Instant::now();
    assert_eq!(g.feed(mv(false), t), InputSignal::None);
    assert_eq!(g.feed(mv(false), ms(t, 100)), InputSignal::None);
    assert_eq!(g.feed(mv(false), ms(t, 400)), InputSignal::None, "the first move is outside the 250 ms window");
}
#[test]
fn esc_twice_within_1s_stops() {
    let mut g = InputGuard::new(Mode::Background, TARGET);
    let t = Instant::now();
    assert_eq!(g.feed(key(ESC, None), t), InputSignal::None);
    assert_eq!(g.feed(key(ESC, None), ms(t, 900)), InputSignal::Stop);
}
#[test]
fn esc_twice_1_2s_apart_does_not() {
    let mut g = InputGuard::new(Mode::Guide, TARGET);
    let t = Instant::now();
    assert_eq!(g.feed(key(ESC, None), t), InputSignal::None);
    assert_eq!(g.feed(key(ESC, None), ms(t, 1200)), InputSignal::None);
}
#[test]
fn modifier_only_keys_ignored() {
    let mut g = InputGuard::new(Mode::Drive, TARGET);
    assert_eq!(g.feed(key(56, Some(TARGET)), Instant::now()), InputSignal::None, "shift alone");
}
#[test]
fn background_ignores_other_app_input() {
    let mut g = InputGuard::new(Mode::Background, TARGET);
    let t = Instant::now();
    assert_eq!(g.feed(key(0, Some(7)), t), InputSignal::None);
    assert_eq!(g.feed(UserInput::Click { tagged: false, window_proc: Some(7) }, t), InputSignal::None);
    for i in 0..5 {
        assert_eq!(g.feed(mv(false), ms(t, i * 10)), InputSignal::None, "moving the pointer does not disturb Background");
    }
}
#[test]
fn background_pauses_on_target_input() {
    let mut g = InputGuard::new(Mode::Background, TARGET);
    assert_eq!(g.feed(key(0, Some(TARGET)), Instant::now()), InputSignal::Pause);
}
#[test]
fn confirm_each_never_pauses() {
    let mut g = InputGuard::new(Mode::ConfirmEach, TARGET);
    assert_eq!(g.feed(key(0, Some(TARGET)), Instant::now()), InputSignal::None);
}
#[test]
fn approvals_blocked_during_posting_plus_300ms() {
    let mut g = InputGuard::new(Mode::Drive, TARGET);
    let t = Instant::now();
    g.posting(ms(t, 100));
    assert!(g.approvals_blocked(ms(t, 50)));
    assert!(g.approvals_blocked(ms(t, 399)));
    assert!(!g.approvals_blocked(ms(t, 400)));
}
#[test]
fn posting_window_can_shorten_when_the_tool_ends() {
    let mut g = InputGuard::new(Mode::Drive, TARGET);
    let t = Instant::now();
    g.posting(ms(t, 10_000));
    g.posting(t);
    assert!(!g.approvals_blocked(ms(t, 400)), "the person can approve right after the tool ends");
}
