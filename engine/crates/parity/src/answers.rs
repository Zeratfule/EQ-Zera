//! `parity <log> --answers [--lane]`: EVERYTHING A SURFACE CAN READ, as one NDJSON stream, for the
//! before/after identity proof of a memory or speed change (perf plan 2026-12-03).
//!
//! `--snapshots` answers the goldens' question; this answers a refactor's: did any byte any reader
//! can see move? One line per answer, so two runs diff with `cmp` and a red run names the line:
//!
//!   * every module's published snapshot, one line each, in delivery order;
//!   * the full combat snapshot, the fight-search corpus, and the per-scope walk (every zone session
//!     and every fight resolved through `selectedId`, which is each fight's damage and healing);
//!   * every finalized fight's TIMELINE (`selectedId` + `timeline`), so a change to how finished
//!     fights are held is read back fight by fight, the timeline-less ones included;
//!   * the fold checkpoint, part by part, since a warm start reads those bytes back.
//!
//! `--lane` folds the engine on the combat lane, the arrangement the app runs; without it the
//! engine is inline, as `--snapshots` has it. Construction is `snapshots()`'s, field for field.
//!
//! The counting allocator in `heap.rs` reports the live heap at the fold's landing and the peak on
//! stderr, so the same run is also the heap measurement. The output is derived from the log and is
//! for a local comparator: it is piped or written to a scratch file, never committed.

use std::io::{BufWriter, Write};
use std::process::ExitCode;

use fold::combat::{CombatEngine, RosterSource, SnapshotOpts};
use serde_json::{json, Value};

use crate::heap;

pub struct Run<'a> {
    pub parser: &'a eqlog::Parser,
    pub bytes: &'a [u8],
    pub deps: fold::ClusterDeps,
    pub launch_ms: i64,
    pub character: &'a str,
    pub lane: bool,
}

pub fn answers(run: Run<'_>) -> ExitCode {
    let before = heap::live();
    let started = std::time::Instant::now();
    let mut engine = CombatEngine::new();
    engine.reset();
    engine.set_player_name(run.character);
    let folder = fold::Fold::new(fold::registered(run.deps), run.launch_ms);
    let mut folder = if run.lane {
        folder.with_combat_lane(engine, None)
    } else {
        folder.with_combat(engine)
    };
    folder.fold_bytes(run.parser, run.bytes);
    // A read drains the lane, so this instant is the fold's landing either way.
    if let Some(lane) = &folder.lane {
        lane.with(|_, _| ());
    }
    let fold_ms = started.elapsed().as_millis();
    let (landed, peak) = (heap::live().saturating_sub(before), heap::peak());
    eprintln!(
        "parity: {} events folded in {fold_ms} ms ({}); fold heap at landing {:.1} MB, process peak {:.1} MB (of which {:.1} MB before the fold)",
        folder.events(),
        if run.lane { "lane" } else { "inline" },
        mb(landed),
        mb(peak),
        mb(before),
    );
    // What one rollback re-base copies (`lane.rs`): a clone of the landed engine.
    let clone_cost = |e: &CombatEngine| {
        let at = heap::live();
        let copy = e.clone();
        let cost = heap::live().saturating_sub(at);
        drop(copy);
        cost
    };
    let cloned = match (&folder.combat, &folder.lane) {
        (Some(e), _) => clone_cost(e),
        (None, Some(lane)) => lane.with(|e, _| clone_cost(e)),
        (None, None) => 0,
    };
    eprintln!(
        "parity: an engine clone (one journal re-base) costs {:.1} MB",
        mb(cloned)
    );
    let ck = folder.checkpoint();
    let stdout = std::io::stdout();
    let mut w = BufWriter::with_capacity(1 << 20, stdout.lock());
    let wrote = write_all(&mut w, &folder, ck.as_ref()).and_then(|()| w.flush());
    if wrote.is_err() {
        eprintln!("parity: could not write the answers");
        return ExitCode::FAILURE;
    }
    ExitCode::SUCCESS
}

fn mb(bytes: usize) -> f64 {
    bytes as f64 / 1_048_576.0
}

fn line(w: &mut impl Write, tag: &str, v: &Value) -> std::io::Result<()> {
    w.write_all(tag.as_bytes())?;
    w.write_all(b"\t")?;
    serde_json::to_writer(&mut *w, v).map_err(std::io::Error::other)?;
    w.write_all(b"\n")
}

fn write_all(
    w: &mut impl Write,
    folder: &fold::Fold,
    ck: Option<&fold::checkpoint::FoldCheckpoint>,
) -> std::io::Result<()> {
    let now = folder.last_ts();
    line(
        w,
        "meta",
        &json!({ "events": folder.events(), "lastTs": now }),
    )?;
    let modules = folder.registry.snapshots();
    for m in modules["modules"].as_array().into_iter().flatten() {
        line(w, &format!("module:{}", m["id"].as_str().unwrap_or("?")), m)?;
    }
    line(w, "skipped", &modules["skipped"])?;
    match (&folder.combat, &folder.lane) {
        (Some(engine), _) => combat(w, engine, folder.registry.roster(), now)?,
        (None, Some(lane)) => lane.with(|engine, roster| combat(w, engine, Some(roster), now))?,
        (None, None) => {}
    }
    checkpoint(w, ck)
}

fn combat(
    w: &mut impl Write,
    engine: &CombatEngine,
    roster: Option<&dyn RosterSource>,
    now: i64,
) -> std::io::Result<()> {
    let full = engine.snapshot(now, &SnapshotOpts::full(), roster);
    line(w, "combat", &full)?;
    line(w, "fights", &Value::Array(engine.fight_summaries(now)))?;
    for scope in engine.walk_scopes(now, roster) {
        let tag = format!("scope:{}", scope["id"].as_str().unwrap_or("?"));
        line(w, &tag, &scope)?;
    }
    for f in engine.fight_summaries(now) {
        let id = f["id"].as_str().unwrap_or_default().to_owned();
        let opts = SnapshotOpts {
            timeline: true,
            ..SnapshotOpts::scope(&id)
        };
        let sel = engine.snapshot(now, &opts, roster);
        let tag = format!("timeline:{id}");
        line(
            w,
            &tag,
            &json!({ "timeline": sel["timeline"], "selectedId": sel["selectedId"] }),
        )?;
    }
    Ok(())
}

fn checkpoint(
    w: &mut impl Write,
    ck: Option<&fold::checkpoint::FoldCheckpoint>,
) -> std::io::Result<()> {
    let Some(ck) = ck else {
        return line(w, "checkpoint", &Value::Null);
    };
    for p in &ck.modules {
        let text = String::from_utf8_lossy(&p.bytes);
        line(
            w,
            &format!("checkpoint:{}", p.id),
            &Value::from(text.as_ref()),
        )?;
    }
    let combat = ck.combat.as_deref().map(String::from_utf8_lossy);
    line(w, "checkpoint:combat", &json!(combat))?;
    line(
        w,
        "checkpoint:meta",
        &json!({ "epochFired": ck.epoch_fired, "session": ck.session, "events": ck.events, "lastTs": ck.last_ts }),
    )
}
