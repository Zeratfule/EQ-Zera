//! The bosses that are beaten without dying.

use super::Ctx;
use crate::event::{Ev, Key, Kind};

/// Bosses that leave the fight beaten instead of dying: who, and how the line that ends it opens.
///
/// Venril Sathir (Veeshan's Peak) is never slain. He shouts this, goes, and a loot chest appears that
/// the log only ever calls `Chest`. One fight in the owner's log (2026-12-09), and a raider confirms
/// the same line in the raid. A player's name holds no space, so no player can shout as him.
const GIVES_UP: [(&str, &str); 1] = [("Venril Sathir", " shouts, 'ENOUGH!")];

/// The boss this line says is beaten, if it is one of those lines.
fn gave_up(text: &str) -> Option<&'static str> {
    GIVES_UP
        .iter()
        .find(|(name, line)| text.strip_prefix(name).is_some_and(|t| t.starts_with(line)))
        .map(|(name, _)| *name)
}

/// The win has nobody's killing blow, so it is the killerless death, marked `gaveUp`.
pub fn classify_gives_up(c: &Ctx, out: &mut Ev) -> bool {
    let Some(name) = gave_up(c.text) else {
        return false;
    };
    out.begin(Kind::Death);
    out.envelope(c.seq, c.ts, c.raw);
    out.s(Key::Name, name);
    out.b(Key::BySelf, false);
    out.b(Key::GaveUp, true);
    true
}

#[cfg(test)]
mod tests {
    use crate::event::Ev;
    use crate::timestamp::Clock;
    use crate::Parser;

    fn parse(text: &str) -> String {
        let p = Parser::new(Clock::new(chrono_tz::America::Los_Angeles), None, None);
        let mut ev = Ev::new();
        let raw = format!("[Wed Dec 09 23:25:26 2026] {text}");
        assert!(p.parse_event(&raw, 0, &mut ev), "line was not timestamped");
        ev.finish().to_string()
    }

    #[test]
    fn venril_sathir_giving_up_is_his_defeat() {
        let out = parse(
            "Venril Sathir shouts, 'ENOUGH!  While this fight, and indeed this whole expedition, has been most elucidating, I believe it's time I take my leave.'",
        );
        assert!(out.starts_with(r#"{"kind":"death","#), "{out}");
        assert!(
            out.ends_with(r#""name":"Venril Sathir","bySelf":false,"gaveUp":true}"#),
            "{out}"
        );
    }

    #[test]
    fn anything_else_about_him_is_not() {
        for text in [
            "Venril Sathir says, 'You will not evade me, Somebody!'",
            "Venril Sathir shouts, 'You will not evade me, Somebody!'",
            "Somebody shouts, 'ENOUGH!  While this fight'",
            "Somebody shouts, 'Venril Sathir shouts, 'ENOUGH!''",
            "You shout, 'Venril Sathir shouts, 'ENOUGH!  While this fight''",
        ] {
            let out = parse(text);
            assert!(!out.starts_with(r#"{"kind":"death""#), "{text} -> {out}");
        }
    }
}
