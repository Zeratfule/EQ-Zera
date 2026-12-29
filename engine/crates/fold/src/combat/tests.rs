//! The unit tests, in a file of their own so the module stays at its factoring line.

use super::*;

fn fold(lines: &[&str]) -> CombatEngine {
    let mut e = CombatEngine::new();
    e.set_player_name("Primitive");
    for line in lines {
        let ev = Event::from_json(line).expect("a JSON object");
        e.on_event(&ev, false, None);
    }
    e
}

/// The same fold, then the handover the tail makes.
fn fold_then_go_live(lines: &[&str]) -> CombatEngine {
    let mut e = fold(lines);
    e.set_live();
    e
}

/// One outgoing hit, as the parser emits it.
fn hit(seq: i64, ts: i64, amount: i64) -> String {
    format!(
        r#"{{"kind":"damage","seq":{seq},"ts":{ts},"raw":"d","attacker":"You","target":"a kodiak","amount":{amount},"dtype":"spell","skill":"Smiting Strike","crit":false}}"#
    )
}

/// A historical fold never leaves hydration, and the whole snapshot-time sweep block hangs off
/// that one flag.
#[test]
fn a_historical_fold_stays_hydrating_and_records_no_lines() {
    let e = fold(&[r#"{"kind":"zone","seq":0,"ts":10,"raw":"z","zone":"Innothule Swamp"}"#]);
    let snap = e.snapshot(10, &SnapshotOpts::full(), None);
    assert_eq!(snap["hydrating"], json!(true));
    assert_eq!(snap["recent"], json!([]));
}

/// …and the handover is the only thing that changes it. Nothing else writes the flag except a
/// live event, the belt-and-braces half of the same handover.
#[test]
fn hydrating_is_true_until_the_handover_and_false_after_it() {
    let lines = [r#"{"kind":"zone","seq":0,"ts":10,"raw":"z","zone":"Najena"}"#];
    let mut e = fold(&lines);
    assert!(
        e.hydrating(),
        "a fold that has not handed over is replaying"
    );
    assert_eq!(
        e.snapshot(10, &SnapshotOpts::full(), None)["hydrating"],
        json!(true)
    );

    e.set_live();
    assert!(!e.hydrating());
    assert_eq!(
        e.snapshot(10, &SnapshotOpts::full(), None)["hydrating"],
        json!(false)
    );

    // …and the fallback path, with no `set_live()` at all: one event the tail delivered says
    // the same thing, before the rest of that event is folded.
    let mut e = fold(&lines);
    let ev = Event::from_json(&hit(1, 1_000, 10)).expect("a JSON object");
    e.on_event(&ev, true, None);
    assert!(!e.hydrating(), "a live event is a live world");
}

/// A live fight closes on elapsed time at the snapshot — the death-linger arm of `eval_closure`,
/// reached by a poll rather than by a line.
#[test]
fn a_live_snapshot_closes_a_fight_the_log_stopped_talking_about() {
    let e = fold_then_go_live(&[
        r#"{"kind":"zone","seq":0,"ts":0,"raw":"z","zone":"Najena"}"#,
        &hit(1, 1_000, 500),
    ]);
    let now = 1_000 + encounter::PRESENCE_GONE_MS;

    let snap = e.snapshot(now, &SnapshotOpts::full(), None);
    assert_eq!(
        snap["segments"][0]["kind"],
        json!("fight"),
        "the open fight was finalized by the poll: {snap}"
    );
    assert_eq!(snap["inCombat"], json!(false));
    // Finalized at the fight's own clock, never at `now`: the closure is deferred, the fight is
    // not. This one is still the one-second floor its single hit earns.
    assert_eq!(snap["segments"][0]["startTs"], json!(1_000));
    assert_eq!(snap["segments"][0]["durationSec"], json!(1.0));
    assert_eq!(snap["segments"][0]["active"], json!(false));
    assert_eq!(snap["segments"][0]["total"], json!(500));
    assert!(
        snap.get("currentTarget").is_none(),
        "a fight that just closed reports no target"
    );
}

/// …and a mid-fold snapshot never does any of that. Same two lines, same instant, a `now` far
/// past every deadline: the fight stays open and the next hit lands in it. A replay whose fight
/// had been finalized by a poll would hand the rest of it to a fresh encounter.
#[test]
fn a_mid_fold_snapshot_sweeps_nothing_and_cannot_split_a_fight() {
    let mut e = fold(&[
        r#"{"kind":"zone","seq":0,"ts":0,"raw":"z","zone":"Najena"}"#,
        &hit(1, 1_000, 43_504),
    ]);
    // The host clock, weeks past every timestamp in the log.
    let snap = e.snapshot(1_800_000_000_000, &SnapshotOpts::full(), None);
    assert_eq!(snap["segments"][0]["kind"], json!("current"));

    let ev = Event::from_json(&hit(2, 2_000, 10_073)).expect("a JSON object");
    e.on_event(&ev, false, None);
    let after = e.snapshot(2_000, &SnapshotOpts::full(), None);
    assert_eq!(
        after["segments"][0]["total"],
        json!(53_577),
        "the poll split the fight: {after}"
    );
    assert_eq!(
        after["segments"]
            .as_array()
            .expect("segments")
            .iter()
            .filter(|s| s["kind"] != json!("zone"))
            .count(),
        1,
        "one fight, not two"
    );
}

/// An uncorroborated charm bind expires at the snapshot: the deadline belongs to whichever
/// reader reaches it first, and between two log lines that reader is the poll.
#[test]
fn a_live_snapshot_sweeps_a_charm_bind_whose_window_closed() {
    let lines = [
        r#"{"kind":"castBegin","seq":0,"ts":0,"raw":"c","spell":"Charm"}"#,
        r#"{"kind":"charm","seq":1,"ts":1000,"raw":"c","mob":"a rock golem"}"#,
    ];
    let horizon = 1_000 + crate::combat::spellfacts::provisional_window_ms("Charm");

    let e = fold_then_go_live(&lines);
    assert!(
        e.st.borrow().pet_names.contains("a rock golem"),
        "the broadcast resolved our own cast, so it bound"
    );
    e.snapshot(horizon - 1, &SnapshotOpts::full(), None);
    assert!(
        e.st.borrow().pet_names.contains("a rock golem"),
        "one ms early is early"
    );
    e.snapshot(horizon, &SnapshotOpts::full(), None);
    assert!(
        !e.st.borrow().pet_names.contains("a rock golem"),
        "the corroboration window closed and the bind is gone"
    );

    // …and the replay is untouched however late the poll.
    let e = fold(&lines);
    e.snapshot(horizon + 1_000_000, &SnapshotOpts::full(), None);
    assert!(e.st.borrow().pet_names.contains("a rock golem"));
}

/// The pet nudge is live-only, and this pins the gate rather than the model: the same two lines
/// arm nothing while replaying and raise a nudge once the tail is running.
#[test]
fn the_pet_nudge_arms_only_once_the_tail_is_running() {
    let summon = r#"{"kind":"castBegin","seq":0,"ts":1000,"raw":"c","spell":"Kintaz's Animation"}"#;

    let mut e = fold(&[]);
    e.set_live();
    let ev = Event::from_json(summon).expect("a JSON object");
    e.on_event(&ev, false, None);
    let shown = 1_000 + petnudge::NUDGE_GRACE_MS;
    assert_eq!(
        e.snapshot(shown, &SnapshotOpts::full(), None)["petNudge"],
        json!({ "summonedTs": 1_000, "expiresTs": 1_000 + petnudge::NUDGE_GRACE_MS + petnudge::NUDGE_SHOW_MS })
    );
    // Absent, never null, in every state but the one — inside the grace, and past the timeout.
    assert!(e
        .snapshot(1_000, &SnapshotOpts::full(), None)
        .get("petNudge")
        .is_none());
    let gone = 1_000 + petnudge::NUDGE_GRACE_MS + petnudge::NUDGE_SHOW_MS;
    assert!(e
        .snapshot(gone, &SnapshotOpts::full(), None)
        .get("petNudge")
        .is_none());

    // A historical fold arms nothing: the arm is gated on `!hydrating` at the cast.
    let e = fold(&[summon]);
    assert!(e
        .snapshot(shown, &SnapshotOpts::full(), None)
        .get("petNudge")
        .is_none());
}

/// `zone` is absent — never null — until the first `You have entered X.` line, because a session
/// that starts mid-zone genuinely cannot say where it is.
#[test]
fn the_zone_is_absent_until_a_zone_line_names_one() {
    let e = fold(&[r#"{"kind":"unknown","seq":0,"ts":1,"raw":"x"}"#]);
    let snap = e.snapshot(1, &SnapshotOpts::full(), None);
    assert!(snap.get("zone").is_none(), "{snap}");
    assert_eq!(snap["zoneSessions"][0]["zone"], json!("Session"));

    let e = fold(&[r#"{"kind":"zone","seq":0,"ts":10,"raw":"z","zone":"Najena"}"#]);
    let snap = e.snapshot(10, &SnapshotOpts::full(), None);
    assert_eq!(snap["zone"], json!("Najena"));
    assert_eq!(snap["segments"][0]["name"], json!("Najena - overall"));
}

/// Re-asserting the stance you are already in moves nothing: `stanceTs` is the ts of the last
/// change, not of the last line that mentioned one.
#[test]
fn re_asserting_the_same_stance_does_not_move_its_timestamp() {
    let e = fold(&[
        r#"{"kind":"stanceChange","seq":0,"ts":1000,"raw":"s","stance":"offensive"}"#,
        r#"{"kind":"stanceChange","seq":1,"ts":2000,"raw":"s","stance":"offensive"}"#,
        r#"{"kind":"invocationChange","seq":2,"ts":3000,"raw":"i","invocation":"inversion"}"#,
        r#"{"kind":"stanceChange","seq":3,"ts":4000,"raw":"s","stance":"defensive"}"#,
    ]);
    let snap = e.snapshot(4000, &SnapshotOpts::full(), None);
    assert_eq!(
        snap["stance"],
        json!({
            "stance": "defensive", "stanceTs": 4000,
            "invocation": "inversion", "invocationTs": 3000
        })
    );
}

/// The stance pair is session-scoped: it survives a zone line, because a stance is not tied to a
/// room. Only `reset()` clears it.
#[test]
fn the_standing_choices_survive_a_zone_line() {
    let e = fold(&[
        r#"{"kind":"stanceChange","seq":0,"ts":1000,"raw":"s","stance":"offensive"}"#,
        r#"{"kind":"zone","seq":1,"ts":2000,"raw":"z","zone":"The Plane of Sky"}"#,
    ]);
    let snap = e.snapshot(2000, &SnapshotOpts::full(), None);
    assert_eq!(snap["stance"]["stance"], json!("offensive"));
    assert_eq!(snap["stance"]["stanceTs"], json!(1000));
}

/// The live stay's floor: a stay with no finalized encounter behind it spans one second, not
/// zero — `Math.max(1, …)` is the definition, not a guard.
#[test]
fn an_unstarted_stay_reports_a_one_second_span() {
    let e = fold(&[r#"{"kind":"zone","seq":0,"ts":10,"raw":"z","zone":"Najena"}"#]);
    let snap = e.snapshot(10, &SnapshotOpts::full(), None);
    assert_eq!(snap["segments"][0]["durationSec"], json!(1.0));
    assert_eq!(snap["segments"][0]["dps"], json!(0.0));
    assert_eq!(snap["zoneSessions"].as_array().expect("live").len(), 1);
    assert_eq!(snap["zoneSessions"][0]["live"], json!(true));
    // Absent on the live entry, which has not ended at all.
    assert!(snap["zoneSessions"][0].get("closedBy").is_none());
}

/// With no landed sample every statistic is absent rather than 0.
#[test]
fn a_slow_rollup_with_no_samples_states_no_statistics() {
    let e = fold(&[]);
    let snap = e.snapshot(0, &SnapshotOpts::full(), None);
    assert_eq!(
        snap["poison"]["slow"],
        json!({ "pulls": 0, "landed": 0, "noLand": 0, "window": 25 })
    );
}

mod more;

/// A hit by `who` on the kodiak, as the parser emits it.
fn hit_by(who: &str, ts: i64, amount: i64) -> String {
    hit(ts, ts, amount).replace(r#""attacker":"You""#, &format!(r#""attacker":"{who}""#))
}

fn claim(who: &str, ts: i64, via: &str) -> String {
    format!(r#"{{"kind":"petClaim","seq":{ts},"ts":{ts},"raw":"c","name":"{who}","via":"{via}"}}"#)
}

/// `(kind, total)` of every row called `who`: the open fight, then each finished one, then the zone.
fn rows_of(e: &CombatEngine, who: &str) -> Vec<(&'static str, i64)> {
    let st = e.st.borrow();
    let fights = st.current.iter().map(|c| &c.agg);
    let aggs = fights.chain(st.history.iter().map(|h| &h.agg));
    aggs.chain([&st.zone_agg])
        .flat_map(|a| a.out.values())
        .filter(|s| s.name == who)
        .map(|s| (s.kind.as_str(), s.total))
        .collect()
}

/// Three fresh pets fight before anyone gives an order, and `/pet leader` is the first word from
/// them. Everything they did is yours, in the finished fight and the open one.
#[test]
fn pets_that_fought_before_their_first_order_keep_that_damage() {
    let pets = ["Zibober", "Gibab", "Konober"];
    let mut lines = vec![r#"{"kind":"zone","seq":0,"ts":10,"raw":"z","zone":"Hate"}"#.to_string()];
    for start in [1_000, 200_000] {
        lines.push(hit(start, start, 10));
        lines.extend(pets.map(|p| hit_by(p, start + 1_000, 100)));
    }
    lines.extend(pets.map(|p| claim(p, 202_000, "leader")));
    lines.extend(pets.map(|p| hit_by(p, 203_000, 50)));
    let e = fold(&lines.iter().map(String::as_str).collect::<Vec<_>>());
    for p in pets {
        assert_eq!(rows_of(&e, p), [("pet", 150), ("pet", 100), ("pet", 250)]);
    }
}

/// Two warders share one name. Nobody has to order them, and one dying while it tanks leaves the
/// other counting in the same row. Somebody else's warder is still somebody else's.
#[test]
fn warders_are_yours_by_name_and_one_dying_does_not_lose_the_other() {
    let warder = "Primitive`s warder";
    let lines = [
        r#"{"kind":"zone","seq":0,"ts":10,"raw":"z","zone":"Hate"}"#.to_string(),
        hit(1_000, 1_000, 10),
        hit_by(warder, 2_000, 100),
        hit_by(warder, 2_000, 40),
        hit_by("Roekai`s warder", 2_000, 7),
        hit(3_000, 3_000, 5)
            .replace("You", "a kodiak")
            .replace(r#""target":"a kodiak""#, &format!(r#""target":"{warder}""#)),
        format!(
            r#"{{"kind":"death","seq":4000,"ts":4000,"raw":"x","name":"{warder}","bySelf":false,"killer":"a kodiak"}}"#
        ),
        hit_by(warder, 5_000, 60),
    ];
    let e = fold(&lines.iter().map(String::as_str).collect::<Vec<_>>());
    assert_eq!(rows_of(&e, warder), [("pet", 200), ("pet", 200)]);
    assert_eq!(rows_of(&e, "Roekai`s warder"), []);
}

/// Another player's pet had the name first. It fought before your last order, which your own pet of
/// that name did not answer, so that fight stays theirs.
#[test]
fn a_namesake_from_before_your_last_order_is_not_yours() {
    let lines = [
        r#"{"kind":"zone","seq":0,"ts":10,"raw":"z","zone":"Hate"}"#.to_string(),
        hit(1_000, 1_000, 10),
        hit_by("Xober", 2_000, 900),
        claim("Jobn", 100_000, "tell"),
        hit(200_000, 200_000, 10),
        hit_by("Xober", 201_000, 70),
        claim("Jobn", 202_000, "tell"),
        claim("Xober", 202_000, "tell"),
        hit_by("Xober", 203_000, 5),
    ];
    let e = fold(&lines.iter().map(String::as_str).collect::<Vec<_>>());
    // The open fight is credited, the old one is not, and the zone total starts from the claim.
    assert_eq!(
        rows_of(&e, "Xober"),
        [("pet", 75), ("other", 900), ("pet", 5)]
    );
}

/// "Following you, Master." before the first order: heard by everyone, so it settles nothing, and it
/// must not cost the pet what it had done.
#[test]
fn a_pet_that_speaks_before_its_first_order_keeps_its_damage() {
    let lines = [
        r#"{"kind":"zone","seq":0,"ts":10,"raw":"z","zone":"Hate"}"#.to_string(),
        hit(1_000, 1_000, 10),
        hit_by("Vebarn", 2_000, 100),
        r#"{"kind":"petSay","seq":3000,"ts":3000,"raw":"s","name":"Vebarn","say":"follow"}"#
            .to_string(),
        hit_by("Vebarn", 4_000, 20),
        claim("Vebarn", 5_000, "tell"),
    ];
    let e = fold(&lines.iter().map(String::as_str).collect::<Vec<_>>());
    assert_eq!(rows_of(&e, "Vebarn"), [("pet", 120), ("pet", 120)]);
}
