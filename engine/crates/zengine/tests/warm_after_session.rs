//! THE WARM START SURVIVES A PLAY SESSION (perf plan 2026-12-03, E6).
//!
//! While live, the engine rewrites `resist-ledger.json` and `message-overlay.json` every minute
//! with what this character's log taught it. The checkpoint key used to hash those files' raw
//! bytes, so after any session the next launch missed and re-scanned the whole log cold. The key
//! now covers what the fold READS from them (`checkpoint::seeds_identity`): every other character's
//! bucket and the buckets' order, never this character's own counts, which the seed discards.
//!
//! Proven both ways here: a session that only rewrote this character's buckets (and reformatted
//! the files) still restores, and the restored engine answers what a cold fold over the same files
//! answers; a change to ANOTHER character's bucket - which the fold does read - is still cold.

mod harness;

use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU32, Ordering};
use std::time::{Duration, Instant};

use harness::{attach_with_state, health, module_snapshot, Client, Engine};
use protocol::generated::{EngineMessage, HealthResultStatus, ReplyResult};
use serde_json::{json, Value};

const FIXTURE: &str = "cw2-loadout-swap-aug2.log";
const PATIENCE: Duration = Duration::from_secs(120);
/// The steady modules of `tests/checkpoint.rs`, plus the two the seeds feed.
const MODULES: [&str; 6] = ["loot", "kills", "roster", "character", "resist", "buffs"];
const OWN: &str = "primitive_freeport";
const OTHER: &str = "other_bertox";

fn repo_root() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR"))
        .ancestors()
        .nth(3)
        .expect("the crate is three levels below the repo root")
        .to_path_buf()
}

struct Scratch(PathBuf);

impl Scratch {
    fn new(tag: &str) -> Self {
        static N: AtomicU32 = AtomicU32::new(0);
        let dir = std::env::temp_dir().join(format!(
            "zengine-warm-{}-{}-{tag}",
            std::process::id(),
            N.fetch_add(1, Ordering::Relaxed)
        ));
        std::fs::create_dir_all(&dir).expect("a scratch dir");
        let log = repo_root().join("tests").join("fixtures").join(FIXTURE);
        std::fs::copy(&log, dir.join("eqlog_Primitive_freeport.txt")).expect("the fixture copies");
        Self(dir)
    }

    fn log(&self) -> PathBuf {
        self.0.join("eqlog_Primitive_freeport.txt")
    }

    /// A state directory holding the two seed files, with `mob` in this character's bucket and
    /// `other_mob` in another character's. `pretty` reformats both, as a different writer would.
    fn state(&self, name: &str, mob: &str, other_mob: &str, pretty: bool) -> PathBuf {
        let dir = self.0.join(name);
        std::fs::create_dir_all(&dir).expect("a state dir");
        let (ledger, overlay) = seeds(mob, other_mob);
        let text = |v: &Value| {
            if pretty {
                serde_json::to_string_pretty(v).expect("json")
            } else {
                v.to_string()
            }
        };
        std::fs::write(dir.join("resist-ledger.json"), text(&ledger)).expect("ledger");
        std::fs::write(dir.join("message-overlay.json"), text(&overlay)).expect("overlay");
        dir
    }
}

impl Drop for Scratch {
    fn drop(&mut self) {
        let _ignored = std::fs::remove_dir_all(&self.0);
    }
}

fn row(mob: &str, land: i64) -> Value {
    json!({ "mobKey": mob, "spellKey": "malosi", "family": "cast", "casterKind": "self",
        "casterLevel": 51, "mobLevel": 20, "debuffs": "", "rank": 0, "overchannel": false,
        "week": "2026-W34", "resist": 4, "land": land, "dmg": { "9": 2 }, "firstTs": 1000, "lastTs": 2000 })
}

fn message(text: &str, count: i64) -> Value {
    json!({ "text": text, "role": "landing", "spells": [{ "spell": "Alacrity", "count": count }] })
}

/// Both files. This character's bucket goes FIRST (the order the fold keeps), or LAST when `mob`
/// starts with `last:`, or nowhere when `mob` is empty - a profile this character never wrote to.
fn seeds(mob: &str, other_mob: &str) -> (Value, Value) {
    let (mob, last) = match mob.strip_prefix("last:") {
        Some(m) => (m, true),
        None => (mob, false),
    };
    let place = |own: Value, other: Value| match (mob.is_empty(), last) {
        (true, _) => vec![other],
        (false, false) => vec![own, other],
        (false, true) => vec![other, own],
    };
    let ledger = json!({ "version": 3, "sources": place(
        json!({ "key": OWN, "rows": [row(mob, 7)] }),
        json!({ "key": OTHER, "rows": [row(other_mob, 3)] }),
    )});
    let overlay = json!({ "version": 2, "updatedAt": format!("2026-08-19T16:21:54.000Z{mob}"), "sources": place(
        json!({ "key": OWN, "messages": [message(&format!("{mob} feels much faster."), 5)] }),
        json!({ "key": OTHER, "messages": [message(&format!("{other_mob} feels much faster."), 2)] }),
    )});
    (ledger, overlay)
}

/// Anything but the reply being waited for: the attach's own reply and the broadcasts.
fn skip(message: &EngineMessage) {
    assert!(
        !matches!(message, EngineMessage::Reply(r) if *r.id != 1),
        "a reply nobody asked for: {message:?}"
    );
}

fn settle_live(client: &mut Client, id: &mut i64) -> i64 {
    let deadline = Instant::now() + PATIENCE;
    loop {
        *id += 1;
        client.send(&health(*id));
        let result = loop {
            match client.recv() {
                EngineMessage::Reply(reply) if *reply.id == *id => {
                    let ReplyResult::HealthResult(result) = reply.result else {
                        panic!("session.health answers with a HealthResult");
                    };
                    break result;
                }
                other => skip(&other),
            }
        };
        if matches!(result.status, HealthResultStatus::Live) {
            return result.events.unwrap_or_default();
        }
        assert!(Instant::now() < deadline, "the fold never went live");
        std::thread::sleep(Duration::from_millis(10));
    }
}

/// Attach, wait for live, and read the modules. The diagnostics come back with the answers.
fn fold(log: &Path, state: &Path) -> (Value, Vec<String>) {
    let mut engine = Engine::watched();
    let mut client = engine.connected();
    let dir = state.to_string_lossy().into_owned();
    client.send(&attach_with_state(1, &log.to_string_lossy(), Some(&dir)));
    let mut id = 10;
    let events = settle_live(&mut client, &mut id);
    let mut out = json!({ "events": events });
    for m in MODULES {
        id += 1;
        client.send(&module_snapshot(id, m));
        let state = loop {
            match client.recv() {
                EngineMessage::Reply(reply) if *reply.id == id => {
                    let ReplyResult::ModuleSnapshotResult(r) = reply.result else {
                        panic!("module.snapshot answers with a ModuleSnapshotResult");
                    };
                    break json!({ "seq": r.seq, "state": r.state });
                }
                other => skip(&other),
            }
        };
        // `buffs` ages its active list by the wall clock; the mined overlay beside it is what the
        // seeds feed, and it is a function of the files and the log alone.
        out[m] = if m == "buffs" {
            state["state"]["overlay"].clone()
        } else {
            state
        };
    }
    drop(client);
    engine.close_stdin_and_wait();
    (out, engine.diagnostics())
}

fn said(lines: &[String], needle: &str) -> bool {
    lines.iter().any(|l| l.contains(needle))
}

#[test]
fn a_session_that_rewrote_only_this_characters_buckets_still_restores_and_answers_the_same() {
    let scratch = Scratch::new("session");
    let state = scratch.state("profile", "a rat", "a bat", false);
    let (_first, said_first) = fold(&scratch.log(), &state);
    assert!(said(&said_first, "checkpoint: written"), "{said_first:?}");

    // The session: this character's buckets now hold other counts, and both files were rewritten
    // in another format. The other character's bucket and the order are what they were.
    scratch.state("profile", "a gnoll", "a bat", true);
    let (warm, said_warm) = fold(&scratch.log(), &state);
    assert!(
        said(&said_warm, "checkpoint: restored"),
        "a session's own rewrite must not cost the warm start: {said_warm:?}"
    );

    // The same files, no checkpoint: a cold fold.
    let cold_state = scratch.state("cold", "a gnoll", "a bat", true);
    let (cold, said_cold) = fold(&scratch.log(), &cold_state);
    assert!(!said(&said_cold, "checkpoint: restored"));
    assert_eq!(
        warm, cold,
        "the restored engine answers what a cold fold answers"
    );
}

#[test]
fn the_first_session_adding_this_characters_bucket_last_still_restores_and_answers_the_same() {
    // A profile with no bucket of this character's yet: the seed appends one, empty, at the end.
    let scratch = Scratch::new("first");
    let state = scratch.state("profile", "", "a bat", false);
    let (_first, said_first) = fold(&scratch.log(), &state);
    assert!(said(&said_first, "checkpoint: written"), "{said_first:?}");
    // The session's write files this character's counts LAST - where the seed had put them.
    scratch.state("profile", "last:a gnoll", "a bat", false);
    let (warm, said_warm) = fold(&scratch.log(), &state);
    assert!(said(&said_warm, "checkpoint: restored"), "{said_warm:?}");
    let cold_state = scratch.state("cold", "last:a gnoll", "a bat", false);
    let (cold, _) = fold(&scratch.log(), &cold_state);
    assert_eq!(
        warm, cold,
        "the restored engine answers what a cold fold answers"
    );
}

#[test]
fn this_characters_bucket_moving_ahead_of_another_is_still_a_cold_fold() {
    // The bucket ORDER is folded (a re-seeded key keeps its place), so it is part of the key.
    let scratch = Scratch::new("moved");
    let state = scratch.state("profile", "last:a rat", "a bat", false);
    let _first = fold(&scratch.log(), &state);
    scratch.state("profile", "a rat", "a bat", false);
    let (_again, said_again) = fold(&scratch.log(), &state);
    assert!(said(&said_again, "not used"), "{said_again:?}");
}

#[test]
fn another_characters_bucket_changing_is_still_a_cold_fold() {
    let scratch = Scratch::new("other");
    let state = scratch.state("profile", "a rat", "a bat", false);
    let _first = fold(&scratch.log(), &state);
    scratch.state("profile", "a rat", "a spite golem", false);
    let (_again, said_again) = fold(&scratch.log(), &state);
    assert!(
        said(&said_again, "not used"),
        "another character's bucket is seeded into the fold, so it is part of the key: {said_again:?}"
    );
    assert!(!said(&said_again, "checkpoint: restored"));
}
