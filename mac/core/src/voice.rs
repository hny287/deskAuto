//! Voice and sounds (spec 4.7, 11): words that help on-device recognition (the open apps and what is on screen), and
//! when DeskAuto's own sounds may play.

/// DeskAuto's sounds (spec 4.7): listening, each step, the countdown, done, needs you, error.
pub const SOUNDS: &[&str] = &["listen", "step", "countdown", "done", "needs", "error"];

/// Recognition hints: the open apps first, then names on screen; short ones only, each once, at most 100.
pub fn hints(apps: &[String], visible_names: &[String]) -> Vec<String> {
    let mut out: Vec<String> = vec![];
    for s in apps.iter().chain(visible_names) {
        let s = s.trim();
        if s.is_empty() || s.split_whitespace().count() > 4 || s.len() > 40 || out.iter().any(|x| x == s) {
            continue;
        }
        out.push(s.to_string());
        if out.len() == 100 {
            break;
        }
    }
    out
}

/// Sounds follow macOS's "Play user interface sound effects" and DeskAuto's mute; under Do Not Disturb only
/// "needs you" (a question or an approval) plays.
pub fn sound_allowed(name: &str, ui_sounds_on: bool, dnd: bool, muted: bool) -> bool {
    SOUNDS.contains(&name) && ui_sounds_on && !muted && (!dnd || name == "needs")
}
