//! THE FOLD'S HEAP, MEASURED EXACTLY, AND HELD TO A BUDGET (perf plan 2026-12-03, §4.3).
//!
//! A counting global allocator (this test binary's own; nothing that ships links it) reads the live
//! heap around a fold of a synthetic log: a PINNED list of committed fixture slices, appended with
//! their stamps moved forward so the fights never overlap - the construction of
//! `scripts/perf/synthLog.mts`, so it is deterministic and contains no owner data. Allocator bytes do
//! not depend on the machine, so these bounds can be tight where a working set could not be.
//!
//! Three claims, each one a regression the perf plan measured on the owner's log:
//!   * the inline fold's live heap stays under its budget (a finished fight that keeps a dead
//!     timeline ring's capacity, E1, was +180 MB there);
//!   * the combat lane's fold - the arrangement the app runs - holds no more than the inline fold
//!     plus 10% plus its capped journal;
//!   * cloning the engine (what each journal re-base does) costs a small fraction of the engine (a
//!     base that deep-copied every finished fight, E3, was +30% heap on the owner's log).
//!
//! ONE test, on purpose: the counter is process-wide, and a second test on another thread would be
//! counted too. `ZENGINE_HEAP_ROUNDS=<n>` folds the slices n times over, to see how it scales.

use std::alloc::{GlobalAlloc, Layout, System};
use std::collections::HashSet;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicUsize, Ordering};

use fold::combat::CombatEngine;
use fold::{registered, ClusterDeps, Fold};

struct Counting;
static LIVE: AtomicUsize = AtomicUsize::new(0);

// SAFETY: forwards every call unchanged to `System`; the counter is bookkeeping beside it.
unsafe impl GlobalAlloc for Counting {
    unsafe fn alloc(&self, layout: Layout) -> *mut u8 {
        let p = System.alloc(layout);
        if !p.is_null() {
            LIVE.fetch_add(layout.size(), Ordering::Relaxed);
        }
        p
    }
    unsafe fn dealloc(&self, ptr: *mut u8, layout: Layout) {
        LIVE.fetch_sub(layout.size(), Ordering::Relaxed);
        System.dealloc(ptr, layout);
    }
    unsafe fn realloc(&self, ptr: *mut u8, layout: Layout, new_size: usize) -> *mut u8 {
        // A failed realloc leaves the old block allocated: count nothing.
        let p = System.realloc(ptr, layout, new_size);
        if !p.is_null() {
            LIVE.fetch_add(new_size, Ordering::Relaxed);
            LIVE.fetch_sub(layout.size(), Ordering::Relaxed);
        }
        p
    }
}

#[global_allocator]
static ALLOC: Counting = Counting;

fn live() -> usize {
    LIVE.load(Ordering::Relaxed)
}

/// The inline fold's live heap at its landing, one round of the pinned slices (3.1 MB of log).
/// MEASURED 2026-12-03 (allocator bytes, release and debug alike): 19.61 MB, with the lane at
/// 22.23 MB and an engine clone 0.38 MB. The bound is ~10% above it (the perf gate's tolerance).
/// The corpus is pinned (`FIXTURES`), so only an engine change can move it; a regression of the
/// kind E1 fixed is far outside it.
const INLINE_BUDGET_BYTES: usize = (43 << 20) / 2;
/// The lane's fold may hold the inline fold, this share more (its roster, buffers), and its journal,
/// whose size the lane caps (`JOURNAL_MAX_BYTES`) independently of the log.
const LANE_OVER_INLINE: f64 = 0.10;
/// A clone of the landed engine may cost at most this share of the engine's own heap.
const CLONE_SHARE: f64 = 0.25;

const ZONE: &str = "America/Los_Angeles";
const CHARACTER: &str = "Primitive";

fn repo_root() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR"))
        .ancestors()
        .nth(3)
        .expect("the crate is three levels below the repo root")
        .to_path_buf()
}

/// Days since 1970-01-01 for a civil date (Howard Hinnant's algorithm), and back.
fn days_from_civil(y: i64, m: i64, d: i64) -> i64 {
    let y = if m <= 2 { y - 1 } else { y };
    let era = y.div_euclid(400);
    let yoe = y - era * 400;
    let doy = (153 * (if m > 2 { m - 3 } else { m + 9 }) + 2) / 5 + d - 1;
    era * 146_097 + yoe * 365 + yoe / 4 - yoe / 100 + doy - 719_468
}

fn civil_from_days(z: i64) -> (i64, i64, i64) {
    let z = z + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    (yoe + era * 400 + i64::from(m <= 2), m, d)
}

const MONTHS: [&str; 12] = [
    "Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
];
const DAYS: [&str; 7] = ["Thu", "Fri", "Sat", "Sun", "Mon", "Tue", "Wed"];

/// `[Thu Sep 10 23:01:59 2026]` as naive seconds, or `None` for a line without a stamp.
fn stamp_secs(line: &str) -> Option<i64> {
    let s = line.get(..26)?;
    if !s.starts_with('[') || !s.ends_with(']') {
        return None;
    }
    let month = MONTHS.iter().position(|m| *m == &s[5..8])? as i64 + 1;
    let num = |a: usize, b: usize| s[a..b].trim().parse::<i64>().ok();
    let days = days_from_civil(num(21, 25)?, month, num(9, 11)?);
    Some(days * 86_400 + num(12, 14)? * 3600 + num(15, 17)? * 60 + num(18, 20)?)
}

fn stamp_of(secs: i64) -> String {
    let days = secs.div_euclid(86_400);
    let rem = secs.rem_euclid(86_400);
    let (y, m, d) = civil_from_days(days);
    let dow = DAYS[days.rem_euclid(7) as usize];
    let month = MONTHS[(m - 1) as usize];
    let (h, mi, s) = (rem / 3600, (rem % 3600) / 60, rem % 60);
    format!("[{dow} {month} {d:02} {h:02}:{mi:02}:{s:02} {y}]")
}

/// THE PINNED CORPUS: the twelve largest fixture slices as of 2026-12-03 (3.2 MB, ~1,000 kills, so
/// well past the 60 fights that keep a timeline). Pinned by name, not discovered, so a fixture
/// added to the tree cannot move this budget; a pinned one that is edited or removed fails loudly.
const FIXTURES: [&str; 12] = [
    "befallen-run.log",
    "cw1-who-anchored.log",
    "cw2-loadout-swap-aug2.log",
    "cw6-swap-back-aug9.log",
    "e2e-combat.log",
    "jos437-finishing-blow.log",
    "p4-pet-buff-kill-credit.log",
    "w40-nife-buff.log",
    "w44-foreign-charm-player-hostile.log",
    "w44-poison-slow-per-mob.log",
    "w59-proc-cast-split.log",
    "wl44-swap-boundary.log",
];

/// The pinned slices, `rounds` times over, each starting an hour after the last one ended.
fn synthetic(rounds: usize) -> Vec<u8> {
    let dir = repo_root().join("tests").join("fixtures");
    let slices: Vec<String> = FIXTURES
        .iter()
        .map(|name| {
            let bytes = fs::read(dir.join(name)).expect("a pinned fixture");
            String::from_utf8_lossy(&bytes).into_owned()
        })
        .collect();
    let mut out = String::new();
    let mut cursor = days_from_civil(2026, 8, 1) * 86_400 + 8 * 3600;
    for _ in 0..rounds {
        for text in &slices {
            let stamps: Vec<i64> = text.lines().filter_map(stamp_secs).collect();
            let (Some(&first), Some(&last)) = (stamps.first(), stamps.iter().max()) else {
                continue;
            };
            let shift = cursor - first;
            for line in text.lines().filter(|l| !l.is_empty()) {
                match stamp_secs(line) {
                    Some(t) => {
                        out.push_str(&stamp_of(t + shift));
                        out.push_str(&line[26..]);
                    }
                    None => out.push_str(line),
                }
                out.push('\n');
            }
            cursor = last + shift + 3600;
        }
    }
    out.into_bytes()
}

fn deps(parser: &eqlog::Parser, launch_ms: i64) -> ClusterDeps {
    let known: HashSet<String> = parser
        .spell_db()
        .map(|db| db.keys().map(str::to_string).collect())
        .unwrap_or_default();
    ClusterDeps {
        known_spell: known,
        spell_classes: parser
            .spell_db()
            .map(fold::modules::combo::evidence::spell_class_index)
            .unwrap_or_default(),
        launch_ms,
        construction_now_ms: launch_ms,
        facts: parser
            .spell_db()
            .map(fold::spell_facts::SpellFacts::project)
            .unwrap_or_default(),
        self_name: Some(CHARACTER.to_string()),
        ..ClusterDeps::default()
    }
}

fn engine() -> CombatEngine {
    let mut engine = CombatEngine::new();
    engine.reset();
    engine.set_player_name(CHARACTER);
    engine
}

const MB: f64 = 1_048_576.0;

#[test]
fn the_fold_holds_its_heap_budget_inline_and_on_the_lane() {
    let rounds = std::env::var("ZENGINE_HEAP_ROUNDS")
        .ok()
        .and_then(|n| n.parse().ok())
        .unwrap_or(1);
    let bytes = synthetic(rounds);
    let tz = ZONE.parse::<eqlog::Tz>().expect("a known zone");
    let parser = eqlog::parser_for(CHARACTER, tz);
    let launch_ms = fold::epoch::launch_ms(&eqlog::Clock::new(tz));

    let base = live();
    let mut inline =
        Fold::new(registered(deps(&parser, launch_ms)), launch_ms).with_combat(engine());
    inline.fold_bytes(&parser, &bytes);
    let inline_heap = live().saturating_sub(base);
    let before_clone = live();
    let engine_clone = inline.combat.as_ref().expect("the engine").clone();
    let clone_heap = live().saturating_sub(before_clone);
    drop(engine_clone);
    drop(inline);

    let base = live();
    let mut laned = Fold::new(registered(deps(&parser, launch_ms)), launch_ms)
        .with_combat_lane(engine(), Some(CHARACTER));
    laned.fold_bytes(&parser, &bytes);
    laned.lane.as_ref().expect("the lane").with(|_, _| ());
    let lane_heap = live().saturating_sub(base);
    drop(laned);

    println!(
        "{:.1} MB of log: inline fold {:.2} MB, lane fold {:.2} MB, engine clone {:.2} MB",
        bytes.len() as f64 / MB,
        inline_heap as f64 / MB,
        lane_heap as f64 / MB,
        clone_heap as f64 / MB,
    );
    if rounds == 1 {
        assert!(
            inline_heap <= INLINE_BUDGET_BYTES,
            "the inline fold holds {inline_heap} bytes, over its {INLINE_BUDGET_BYTES}-byte budget"
        );
    }
    assert!(
        lane_heap as f64
            <= inline_heap as f64 * (1.0 + LANE_OVER_INLINE) + fold::lane::JOURNAL_MAX_BYTES as f64,
        "the lane's fold holds {lane_heap} bytes against the inline fold's {inline_heap}"
    );
    assert!(
        clone_heap as f64 <= inline_heap as f64 * CLONE_SHARE,
        "an engine clone (one journal re-base) costs {clone_heap} bytes of a {inline_heap}-byte fold"
    );
}
