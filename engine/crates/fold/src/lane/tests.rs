//! The lane's unit tests, in a file of their own so `lane.rs` stays at its factoring line.

use super::*;
use crate::combat::SnapshotOpts;

/// The `raw` of the one line `fold_one` panics on under test.
pub(super) const EXPLODING_RAW: &str = "a line that panics";

fn engine() -> CombatEngine {
    let mut engine = CombatEngine::new();
    engine.reset();
    engine.set_player_name("Primitive");
    engine
}

fn lane() -> CombatLane {
    CombatLane::start(engine(), RosterModule::new(Some("Primitive")))
}

/// A lane whose journal re-bases every `n` events, so a panic lands after a mid-stream re-base.
fn lane_rebasing_every(n: usize) -> CombatLane {
    CombatLane::start_with(engine(), RosterModule::new(Some("Primitive")), n)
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

/// Where the panicking line goes in `three_fights`.
#[derive(Clone, Copy, PartialEq)]
enum Bad {
    None,
    MidFight,
    BetweenFights,
}

/// Three fights ten minutes apart (fight 1 at 1 s, fight 2 at 600 s, fight 3 at 1,200 s).
fn three_fights(lane: &CombatLane, bad: Bad, live: bool) {
    let mut seq = 0;
    let mut next = || {
        seq += 1;
        seq
    };
    for i in 0..5 {
        lane.push(&hit(next(), 1_000 + i * 1_000, "a bat", 10), live);
    }
    if bad == Bad::BetweenFights {
        lane.push(
            &hit_raw(next(), 300_000, "a fire beetle", 999, EXPLODING_RAW),
            live,
        );
    }
    for i in 0..5 {
        let ts = 600_000 + i * 1_000;
        lane.push(&hit(next(), ts, "a fire beetle", 25), live);
        if i == 2 && bad == Bad::MidFight {
            lane.push(
                &hit_raw(next(), ts, "a fire beetle", 999, EXPLODING_RAW),
                live,
            );
        }
    }
    for i in 0..5 {
        lane.push(&hit(next(), 1_200_000 + i * 1_000, "a snake", 7), live);
    }
}

fn snapshot(lane: &CombatLane) -> Value {
    lane.with(|e, r| e.snapshot(1_300_000, &SnapshotOpts::full(), Some(r)))
}

/// The fight ids, oldest first.
fn fight_ids(lane: &CombatLane) -> Vec<String> {
    let mut ids: Vec<String> = snapshot(lane)["segments"]
        .as_array()
        .expect("segments")
        .iter()
        .filter_map(|s| s["id"].as_str().map(str::to_owned))
        .filter(|id| id != "zone")
        .collect();
    ids.reverse();
    ids
}

/// The skipped lines the reader would attribute to `id`.
fn skipped_in(lane: &CombatLane, id: &str) -> u32 {
    let (after, upto) = lane
        .with(|e, _| e.skip_window(id))
        .expect("a fight this lane holds");
    lane.skipped_between(after, upto).0
}

/// THE OWNER'S RULING, held: a line that panics mid-fight is skipped, the half-update it made is
/// rolled back, and every number - that fight's, and the fights either side - is exactly what a
/// fold of the log without that line produces. The meter then goes live as normal.
#[test]
fn a_panicking_line_mid_fight_leaves_every_number_as_if_it_were_absent() {
    let reference = lane();
    three_fights(&reference, Bad::None, false);
    let skipped = lane();
    three_fights(&skipped, Bad::MidFight, false);

    let without = snapshot(&reference);
    let with = snapshot(&skipped);
    assert_eq!(
        with["segments"], without["segments"],
        "every fight's totals match the fold without the line - the 999 never landed"
    );
    assert_eq!(with["zoneSessions"], without["zoneSessions"]);
    assert_eq!(skipped.skipped(), 1);
    assert_eq!(
        skipped.fault(),
        None,
        "a skipped line is not a fault: the lane runs on"
    );

    skipped.set_live();
    assert_eq!(
        snapshot(&skipped)["hydrating"],
        serde_json::json!(false),
        "and it goes live"
    );
}

/// The fight a skipped line is counted against is decided by its TIMESTAMP at read time: the fight
/// whose span covers it, or - for a line between two fights - the next one.
#[test]
fn a_skipped_line_is_counted_against_the_fight_its_timestamp_falls_in() {
    for (bad, which) in [(Bad::MidFight, 1), (Bad::BetweenFights, 1)] {
        let lane = lane();
        three_fights(&lane, bad, false);
        let ids = fight_ids(&lane);
        assert_eq!(ids.len(), 3, "three fights: {ids:?}");
        for (i, id) in ids.iter().enumerate() {
            assert_eq!(skipped_in(&lane, id), u32::from(i == which), "fight {i}");
        }
        assert_eq!(skipped_in(&lane, "zone"), 1, "the zone stay counts it too");
    }
}

/// A rollback after the journal re-based mid-stream is just as exact.
#[test]
fn a_panic_after_a_mid_stream_rebase_is_still_exact() {
    let reference = lane_rebasing_every(4);
    three_fights(&reference, Bad::None, false);
    let skipped = lane_rebasing_every(4);
    three_fights(&skipped, Bad::MidFight, false);
    assert_eq!(
        snapshot(&skipped)["segments"],
        snapshot(&reference)["segments"]
    );
}

/// …and so is one in the live tail, with no reader sweeping between the batches.
#[test]
fn a_panic_in_the_live_tail_is_rolled_back_too() {
    let reference = lane();
    reference.set_live();
    three_fights(&reference, Bad::None, true);
    let skipped = lane();
    skipped.set_live();
    three_fights(&skipped, Bad::MidFight, true);
    assert_eq!(
        snapshot(&skipped)["segments"],
        snapshot(&reference)["segments"]
    );
    assert_eq!(skipped.skipped(), 1);
}

/// A message that panics (not a line) is skipped the same way, counted APART from log lines, and
/// the lane keeps going.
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
    assert_eq!(lane.skipped(), 0, "no log line was lost");
    assert_eq!(lane.skipped_messages(), 1);
}

/// THOUSANDS OF BAD LINES DO NOT BRING THE STALL BACK. Past the rollback budget a line is skipped
/// without a replay, so the cost stays bounded; the lane goes live, every line is counted, and the
/// fights they fell in say their numbers are approximate.
#[test]
fn ten_thousand_panicking_lines_finish_in_bounded_time_and_go_live() {
    let lane = lane();
    let started = std::time::Instant::now();
    let mut seq = 0;
    for i in 0..50_000_i64 {
        seq += 1;
        let ts = 1_000 + i * 100;
        if i % 5 == 0 {
            lane.push(&hit_raw(seq, ts, "a bat", 1, EXPLODING_RAW), false);
        } else {
            lane.push(&hit(seq, ts, "a bat", 10), false);
        }
    }
    lane.set_live();
    assert_eq!(snapshot(&lane)["hydrating"], serde_json::json!(false));
    assert!(
        started.elapsed() < std::time::Duration::from_secs(60),
        "bounded: {:?}",
        started.elapsed()
    );
    assert_eq!(lane.skipped(), 10_000);
    let (n, approximate) = lane.skipped_between(i64::MIN, i64::MAX);
    assert_eq!(n, 10_000);
    assert!(
        approximate,
        "past the budget the numbers are said to be approximate"
    );
}
