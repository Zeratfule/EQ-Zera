//! The lane's unit tests, in a file of their own so `lane.rs` stays at its factoring line.

use super::*;
use crate::combat::SnapshotOpts;

/// The `raw` of the one line `fold_one` panics on under test.
pub(super) const EXPLODING_RAW: &str = "a line that panics";

fn lane() -> CombatLane {
    let mut engine = CombatEngine::new();
    engine.reset();
    engine.set_player_name("Primitive");
    CombatLane::start(engine, RosterModule::new(Some("Primitive")))
}

fn hit_raw(seq: i64, ts: i64, target: &str, amount: i64, raw: &str) -> Event<'static> {
    let line = format!(
        r#"{{"kind":"damage","seq":{seq},"ts":{ts},"raw":"{raw}","attacker":"You","target":"{target}","amount":{amount},"dtype":"melee","skill":"slash","crit":false}}"#
    );
    Event::from_json(&line).expect("a JSON object")
}

fn hit(seq: i64, ts: i64, target: &str, amount: i64) -> Event<'static> {
    hit_raw(seq, ts, target, amount, "r")
}

/// Three fights minutes apart; the middle one carries the panicking line when `explode` is set.
fn three_fights(lane: &CombatLane, explode: bool) -> Option<String> {
    let mut seq = 0;
    let mut next = || {
        seq += 1;
        seq
    };
    for i in 0..5 {
        lane.push(&hit(next(), 1_000 + i * 1_000, "a bat", 10), false);
    }
    let mut middle = None;
    for i in 0..5 {
        let ts = 600_000 + i * 1_000;
        lane.push(&hit(next(), ts, "a fire beetle", 25), false);
        if i == 2 && explode {
            lane.push(
                &hit_raw(next(), ts, "a fire beetle", 999, EXPLODING_RAW),
                false,
            );
            middle = lane.with(|e, _| e.open_fight_id());
        }
    }
    for i in 0..5 {
        lane.push(&hit(next(), 1_200_000 + i * 1_000, "a snake", 7), false);
    }
    middle
}

fn snapshot(lane: &CombatLane) -> Value {
    lane.with(|e, r| e.snapshot(1_300_000, &SnapshotOpts::full(), Some(r)))
}

/// THE OWNER'S RULING, held: a line that panics mid-fight is skipped, the half-update it made is
/// rolled back, and every number - that fight's, and the fights either side - is exactly what a
/// fold of the log without that line produces. The meter then goes live as normal.
#[test]
fn a_panicking_line_mid_fight_leaves_every_number_as_if_it_were_absent() {
    let reference = lane();
    three_fights(&reference, false);
    let skipped = lane();
    let middle = three_fights(&skipped, true).expect("the middle fight was open");

    let without = snapshot(&reference);
    let with = snapshot(&skipped);
    assert_eq!(
        with["segments"], without["segments"],
        "every fight's totals match the fold without the line - the 999 never landed"
    );
    assert_eq!(with["zoneSessions"], without["zoneSessions"]);

    assert_eq!(skipped.skipped(), 1);
    assert_eq!(
        skipped.skipped_in(&middle),
        1,
        "the fight it fell in is marked"
    );
    assert_eq!(
        skipped.skipped_in("zone"),
        1,
        "…and the zone aggregate it also fed"
    );
    assert_eq!(
        skipped.fault(),
        None,
        "a skipped line is not a fault: the lane runs on"
    );

    skipped.set_live();
    assert_eq!(
        snapshot(&skipped)["hydrating"],
        serde_json::json!(false),
        "and the meter goes live"
    );
}

/// The fights either side are not marked: the note belongs to the one fight it is about.
#[test]
fn only_the_fight_the_line_fell_in_is_marked() {
    let skipped = lane();
    let middle = three_fights(&skipped, true).expect("the middle fight was open");
    let ids: Vec<String> = snapshot(&skipped)["segments"]
        .as_array()
        .expect("segments")
        .iter()
        .filter_map(|s| s["id"].as_str().map(str::to_owned))
        .filter(|id| id != "zone")
        .collect();
    assert!(ids.len() >= 3, "three fights: {ids:?}");
    for id in ids {
        let want = u32::from(id == middle);
        assert_eq!(skipped.skipped_in(&id), want, "{id}");
    }
}

/// A message that panics (not a line) is skipped the same way, and the lane keeps going.
#[test]
fn a_panicking_message_is_skipped_and_the_lane_goes_live() {
    let lane = lane();
    lane.push(&hit(1, 1_000, "a bat", 10), false);
    lane.flush();
    lane.send(Msg::Explode);
    lane.push(&hit(2, 2_000, "a bat", 10), false);
    lane.set_live();
    let snap = snapshot(&lane);
    assert_eq!(snap["hydrating"], serde_json::json!(false));
    assert_eq!(snap["segments"][0]["total"], serde_json::json!(20));
    assert_eq!(lane.skipped(), 1);
    assert_eq!(lane.fault(), None);
}
