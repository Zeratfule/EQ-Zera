//! Where a looted item went, in every "You looted ..." sentence the client prints for it.

use eqlog::event::Ev;
use eqlog::parse::Parser;
use eqlog::timestamp::Clock;

fn parse_one(p: &Parser, raw: &str) -> String {
    let mut ev = Ev::new();
    assert!(p.parse_event(raw, 0, &mut ev), "line was not timestamped");
    ev.finish().to_string()
}

fn bare() -> Parser {
    Parser::new(
        Clock::new(chrono_tz::America::Los_Angeles),
        None,
        Some("Primitive".to_string()),
    )
}

/// COLLECTIONS (the Dec 2026 patch): armor that belongs to a set goes straight there, off a corpse
/// or a chest, and a second copy merges in place. Both were `unknown`, so the drop vanished.
#[test]
fn loot_routed_to_the_collections_is_still_loot() {
    let p = bare();
    let stored = parse_one(
        &p,
        "[Mon Dec 28 19:05:59 2026] You looted a Legionnaire Scale Helm from a nightmare's corpse and stored it in your collections",
    );
    assert!(
        stored.ends_with(
            r#""item":"Legionnaire Scale Helm","source":"a nightmare","sourceKind":"corpse","disposition":"collection"}"#
        ),
        "{stored}"
    );
    let merged = parse_one(
        &p,
        "[Tue Dec 08 16:18:41 2026] You looted an Elder Spiritist's Gauntlets +4 from Reward Chest and merged it in your collections to create an Elder Spiritist's Gauntlets +5",
    );
    assert!(
        merged.ends_with(
            r#""item":"Elder Spiritist's Gauntlets +4","source":"Reward Chest","sourceKind":"chest","disposition":"combined","created":"Elder Spiritist's Gauntlets +5"}"#
        ),
        "{merged}"
    );
    // The three older destinations share the rule and keep their own names.
    for (place, want) in [
        ("currency", "currency"),
        ("Dragon Hoard", "hoard"),
        ("tradeskill depot", "depot"),
    ] {
        let raw = format!("[Mon Dec 28 19:05:59 2026] You looted a Wind Rune from a gnoll's corpse and stored it in your {place}");
        let got = parse_one(&p, &raw);
        assert!(
            got.ends_with(&format!(r#""disposition":"{want}"}}"#)),
            "{got}"
        );
    }
}

/// A chest whose whole name is `Chest` prints a stray space after it (owner's log, 2026-12-09). It
/// used to end up inside the item's name.
#[test]
fn a_chest_with_no_other_name_is_a_source_and_not_part_of_the_item() {
    let p = bare();
    for (raw, want) in [
        (
            "[Wed Dec 09 16:49:58 2026] --You have looted a Curio of Rage from Chest .--",
            r#""item":"Curio of Rage","source":"Chest","sourceKind":"chest"}"#,
        ),
        (
            "[Wed Dec 09 23:26:18 2026] You looted a Wild Lord's Trousers from Chest  and stored it in your collections",
            r#""item":"Wild Lord's Trousers","source":"Chest","sourceKind":"chest","disposition":"collection"}"#,
        ),
    ] {
        let got = parse_one(&p, raw);
        assert!(got.ends_with(want), "{got}");
    }
}
