//! THE COMBAT LANE: the combat engine folding on a thread of its own (Z Engine, 2026-09-07).
//!
//! Measured on the owner's 142 MB log, the combat engine is 59% of the module fold and the other
//! nineteen modules are the rest, and the two ran in turn. Here the fold thread delivers every event
//! the bus observes - primaries and derived alike, in bus order - to a second thread that folds the
//! engine, and the wall clock becomes the slower of the two rather than their sum.
//!
//! WHAT THE ENGINE READS, AND WHY IT STAYS EXACT. The engine reads exactly one thing outside its
//! own state: the roster module, as folded up to and including the event being delivered
//! (`Fold::observe` hands it `registry.roster()` after the modules have taken the line). The roster
//! is a pure function of the events and of the `roster` defines, and it emits nothing and never
//! ticks, so this lane folds a second `RosterModule` beside the engine over the same stream and the
//! same defines, in the same order. The engine therefore sees, on every event, the roster state it
//! would have seen inline. `tests/lane_parity.rs` proves it: every fixture, and the owner's whole
//! log when `ZENGINE_LANE_LOG` names one, folds to byte-identical combat snapshots both ways.
//!
//! WHERE THE FOLD THREAD WAITS. Never per event: events are buffered and sent in batches, and the
//! lane runs behind by at most `IN_FLIGHT` batches. The fold thread waits only when something
//! needs the engine's state (a snapshot, a fight search, a session mark, a define the roster must
//! see in order) - `sync` drains the lane, then the state is read under the mutex while the lane
//! is parked. Those are slice-boundary acts, a handful per scan, and once per poll in the tail.
//!
//! ONE THREAD, NAMED, at the process's own priority. It ends when the lane is dropped.
//!
//! A LINE THAT PANICS IS SKIPPED, AND THE METER STAYS EXACT (a v1.31.0 report: "it just spins on
//! reading logs, only the combat side"; owner ruling, 2026-12-02). This thread used to have no guard
//! at all: one panic killed it, every later message (`SetLive` included) was dropped in silence, and
//! the meter stayed `hydrating` for the rest of the session and every launch after. Now every unit
//! of work runs under `catch_unwind`, and a panic is ROLLED BACK rather than merely survived: a
//! panic mid-event can leave a fight's totals half-updated, so the lane keeps a [`Journal`] - the
//! engine and roster as of a recent moment, and every event folded since - and on a panic it puts
//! that base back and re-folds the journal without the bad line. During a historical replay the
//! result is exactly the fold of the log minus that one line: every other fight, before and after,
//! is identical to a run that never saw it. In the LIVE tail it is exact up to one thing the journal
//! does not record: a reader's snapshot-time sweep ages the model to "now" between batches, and a
//! rollback re-folds the journalled events without those sweeps. The next read ages it again, so
//! what can differ is the rare order of a sweep-closed fight against a line that arrived after it.
//!
//! A ROLLBACK HAS A BUDGET, AND THE LANE NEVER STOPS. Each rollback costs a replay and a fresh base
//! (one engine clone), so a log with thousands of bad lines must not pay that thousands of times.
//! After [`ROLLBACK_BUDGET`] rollbacks a panicking line is skipped WITHOUT one: the lane carries on
//! from whatever state the panic left, and that line is marked approximate, so the fight it fell in
//! can say its numbers may be slightly off. Every skipped line, rolled back or not, is counted by
//! its timestamp; the reader asks which fight's span covers it ([`CombatLane::skipped_between`]).
//!
//! AND NO PANIC TEXT LEAVES THIS FILE. A Rust panic can quote the string it failed on, and here that
//! string is a line out of somebody's log. The lane keeps no panic message, and the thread's panic
//! output is one fixed line with a source location (`quiet_lane_panics`); the engine binary installs
//! the same rule for every other thread.
//!
//! The skip counts are session state: they are not part of a checkpoint, so a launch that resumes
//! from one starts them at zero (the lines before the checkpoint are not re-read).

use std::cell::RefCell;
use std::io::Write;
use std::panic::{catch_unwind, AssertUnwindSafe};
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::mpsc::{sync_channel, Receiver, SyncSender};
use std::sync::{Arc, Mutex, MutexGuard, Once};
use std::thread;

use serde_json::Value;

use crate::combat::{CombatEngine, RosterSource};
use crate::event::Event;
use crate::modules::roster::RosterModule;
use crate::EqModule;

/// Events buffered on the fold thread before a batch is sent.
const BATCH: usize = 2_048;
/// Batches the lane may run behind by before the fold thread waits on it.
const IN_FLIGHT: usize = 8;
/// How many events the journal holds before it re-bases (clones the engine afresh).
///
/// A RE-BASE IS CHEAP NOW (perf plan 2026-12-03, E3). It used to deep-copy every finished fight:
/// ~116-126 ms per clone of a 71 MB log's engine, ~104 MB of heap on the owner's 164 MB log, and
/// the lane's fold measured +30% heap and +21-31% scan time over the inline engine for it. Finished
/// fights are now `Arc`-shared between the live engine and the base (`EngineState::history`), so a
/// clone copies the open fight and the session-level models only - 0.5 MB on the fixture corpus
/// (`tests/heap_budget.rs`), 3 MB at the end of the owner's log. That is what lets both caps come
/// down: the journal's events are now most of what the lane holds beyond the inline engine, and a
/// rollback replays at most this many.
///
/// WHERE THEY SIT, MEASURED on the owner's 164 MB log (2.0M events, release; a re-base timed
/// around the clone, the old base's drop included), caps → re-bases, lane CPU in them, fold heap:
///    16,384 /  4 MB → 275 × 5.4 ms = 1.48 s, 116.6 MB
///    32,768 /  8 MB → 137 × 6.4 ms = 0.88 s, 120.8 MB
///    65,536 / 16 MB →  68 × 7.6 ms = 0.52 s, 133.4 MB
///   131,072 / 32 MB →  34 × 9.9 ms = 0.34 s, 143.7 MB
/// Wall-clock fold time was 15.4-16.6 s in every row (the lane runs beside the fold thread) against
/// 16.0-16.3 s before the sharing. The middle row: under a second of lane CPU, +4 MB.
pub const JOURNAL_MAX_EVENTS: usize = 32_768;
/// …and the most memory the journalled events may hold (estimated per event, `event_bytes`), so a
/// stream of heavy events re-bases sooner rather than growing the process.
pub const JOURNAL_MAX_BYTES: usize = 8 * 1024 * 1024;
/// How many panics are rolled back before the rest are skipped without a rollback (see the header).
/// 32 rollbacks cost at most 32 clones and replays of a journal that each rollback empties.
pub const ROLLBACK_BUDGET: u32 = 32;
/// How many skipped lines are remembered by timestamp; past it only the total keeps counting.
const SKIPPED_LINES_CAP: usize = 100_000;
/// The lane thread's name. The panic hook keys on it (`quiet_lane_panics`).
const LANE_THREAD: &str = "zengine-combat";
/// How many lane panics the hook prints before it falls silent (the count is kept regardless).
const LANE_PANIC_LINES: u32 = 16;

/// What the lane owns: the engine and its private roster.
pub struct LaneState {
    pub engine: CombatEngine,
    pub roster: RosterModule,
}

/// One line the lane could not fold.
#[derive(Debug, Clone, Copy)]
struct SkippedLine {
    /// The line's own log timestamp, which places it in a fight at read time.
    ts: i64,
    /// Skipped after the rollback budget was spent: the state may carry part of it.
    approximate: bool,
}

/// What the lane has had to skip, and whether it is still running, shared with its readers.
#[derive(Debug, Default)]
struct LaneHealth {
    /// Every log line skipped because folding it panicked.
    line_count: u32,
    /// The same lines by timestamp, up to `SKIPPED_LINES_CAP`.
    lines: Vec<SkippedLine>,
    /// Non-line messages (a define, a mark, …) skipped because applying them panicked. Not "a log
    /// line could not be read", so counted apart.
    messages: u32,
    /// Rollbacks spent against `ROLLBACK_BUDGET`.
    rollbacks: u32,
    /// The thread is gone, so nothing is being folded at all.
    gone: bool,
}

enum Msg {
    Fold(Vec<(Event<'static>, bool)>),
    Define(Value),
    Reset,
    SetLive,
    Mark(i64, SyncSender<bool>),
    Sync(SyncSender<()>),
    Restore(Vec<u8>, Option<Vec<u8>>, SyncSender<bool>),
    /// A panic on demand, for the tests that hold the guard to its word.
    #[cfg(test)]
    Explode,
}

pub struct CombatLane {
    tx: SyncSender<Msg>,
    state: Arc<Mutex<LaneState>>,
    buf: RefCell<Vec<(Event<'static>, bool)>>,
    health: Arc<Mutex<LaneHealth>>,
}

impl CombatLane {
    /// Start the lane around an engine and the roster it will read. The engine is expected reset
    /// and named already, exactly as `Fold::with_combat` expects it.
    pub fn start(engine: CombatEngine, roster: RosterModule) -> Self {
        Self::start_with(engine, roster, JOURNAL_MAX_EVENTS)
    }

    fn start_with(engine: CombatEngine, roster: RosterModule, max_events: usize) -> Self {
        quiet_lane_panics();
        let journal = Journal::new(&engine, &roster, max_events);
        let state = Arc::new(Mutex::new(LaneState { engine, roster }));
        let health = Arc::new(Mutex::new(LaneHealth::default()));
        let (tx, rx) = sync_channel::<Msg>(IN_FLIGHT);
        let worker = Arc::clone(&state);
        let worker_health = Arc::clone(&health);
        // A thread that could not be started leaves every send failing, and `send` turns the first
        // failure into a stated fault - so a lane with no thread says so rather than serving an
        // engine that never folded anything.
        let _handle = thread::Builder::new()
            .name(LANE_THREAD.to_owned())
            .spawn(move || run(&worker, &rx, &worker_health, journal));
        Self {
            tx,
            state,
            buf: RefCell::new(Vec::with_capacity(BATCH)),
            health,
        }
    }

    /// WHY THIS LANE CAN NO LONGER ANSWER, or `None` while it can. The only such state is a lane
    /// whose thread is gone: a panic never stops the lane (see the header).
    pub fn fault(&self) -> Option<String> {
        lock_health(&self.health)
            .gone
            .then(|| "the combat engine's thread is gone".to_owned())
    }

    /// How many log lines this lane has skipped because folding them panicked.
    pub fn skipped(&self) -> u32 {
        lock_health(&self.health).line_count
    }

    /// How many non-line messages it skipped for the same reason.
    pub fn skipped_messages(&self) -> u32 {
        lock_health(&self.health).messages
    }

    /// The skipped lines whose timestamp falls in `(after, upto]` - a fight's span, from
    /// `CombatEngine::skip_window` - and whether any of them was skipped without a rollback.
    pub fn skipped_between(&self, after: i64, upto: i64) -> (u32, bool) {
        let h = lock_health(&self.health);
        h.lines
            .iter()
            .filter(|l| l.ts > after && l.ts <= upto)
            .fold((0, false), |(n, approx), l| {
                (n.saturating_add(1), approx || l.approximate)
            })
    }

    /// One event on the bus, as `Fold::observe` saw it. Buffered; sent when the batch is full.
    pub fn push(&self, ev: &Event<'_>, live: bool) {
        let mut buf = self.buf.borrow_mut();
        buf.push((ev.to_static(), live));
        if buf.len() >= BATCH {
            let batch = std::mem::replace(&mut *buf, Vec::with_capacity(BATCH));
            drop(buf);
            self.send(Msg::Fold(batch));
        }
    }

    fn flush(&self) {
        let batch = std::mem::take(&mut *self.buf.borrow_mut());
        if !batch.is_empty() {
            self.send(Msg::Fold(batch));
        }
    }

    fn send(&self, msg: Msg) {
        // A closed lane (its thread gone) drops the message: nothing else can be done from here,
        // and the reader's `with` will then serve whatever the engine last was - so the drop is
        // recorded as a fault, which is what lets the engine refuse rather than serve that.
        if self.tx.send(msg).is_err() {
            lock_health(&self.health).gone = true;
        }
    }

    /// Wait until the lane has folded everything sent so far.
    fn sync(&self) {
        self.flush();
        let (done, ack) = sync_channel::<()>(1);
        self.send(Msg::Sync(done));
        let _gone = ack.recv();
    }

    /// The engine and its roster, caught up to every event delivered so far, for one read (or a
    /// snapshot-time sweep, which is a read that ages). The lane is parked while `f` runs.
    pub fn with<R>(&self, f: impl FnOnce(&mut CombatEngine, &dyn RosterSource) -> R) -> R {
        self.sync();
        let mut guard = self.lock();
        let LaneState { engine, roster } = &mut *guard;
        f(engine, roster)
    }

    fn lock(&self) -> MutexGuard<'_, LaneState> {
        self.state
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner)
    }

    /// A `roster` define, delivered in order with the events around it.
    pub fn define_roster(&self, payload: &Value) {
        self.flush();
        self.send(Msg::Define(payload.clone()));
    }

    pub fn reset(&self) {
        self.flush();
        self.send(Msg::Reset);
    }

    pub fn set_live(&self) {
        self.flush();
        self.send(Msg::SetLive);
    }

    /// Put a checkpoint's engine bytes (and the roster module's, for the lane's own roster) onto
    /// the lane, in order with everything sent before. `false` when either half refuses.
    pub fn restore(&self, engine: &[u8], roster: Option<&[u8]>) -> bool {
        self.flush();
        let (reply, answer) = sync_channel::<bool>(1);
        self.send(Msg::Restore(
            engine.to_vec(),
            roster.map(<[u8]>::to_vec),
            reply,
        ));
        answer.recv().unwrap_or(false)
    }

    /// `CombatEngine::session_mark`, answered by the lane after everything before it was folded.
    pub fn session_mark(&self, at: i64) -> bool {
        self.flush();
        let (reply, answer) = sync_channel::<bool>(1);
        self.send(Msg::Mark(at, reply));
        answer.recv().unwrap_or(false)
    }
}

/// THE ROLLBACK POINT: the engine and roster as of a recent moment, and every event folded since.
///
/// A panic puts the base back and re-folds the events, which is the fold of the log minus the line
/// that panicked - exact, because the fold is a pure function of its events and defines in order.
/// Every message that is not a batch re-bases, so the journal only ever has to replay EVENTS.
struct Journal {
    /// `None` only between a rollback taking the base and the re-base that follows it.
    base: Option<(CombatEngine, RosterModule)>,
    events: Vec<(Event<'static>, bool)>,
    bytes: usize,
    max_events: usize,
}

impl Journal {
    fn new(engine: &CombatEngine, roster: &RosterModule, max_events: usize) -> Self {
        Self {
            base: Some((engine.clone(), roster.clone())),
            events: Vec::new(),
            bytes: 0,
            max_events,
        }
    }

    fn rebase(&mut self, engine: &CombatEngine, roster: &RosterModule) {
        self.base = Some((engine.clone(), roster.clone()));
        self.events.clear();
        self.bytes = 0;
    }

    fn full(&self) -> bool {
        self.events.len() >= self.max_events || self.bytes >= JOURNAL_MAX_BYTES
    }

    fn record(&mut self, ev: Event<'static>, live: bool) {
        self.bytes = self.bytes.saturating_add(event_bytes(&ev));
        self.events.push((ev, live));
    }

    /// Put the base back - MOVED out, not cloned - re-fold every journalled event, and re-base on
    /// the result so the next panic replays nothing it did not have to. Returns the timestamps of
    /// any journalled event that panicked on the replay (it should not: it did not the first time),
    /// which is dropped like the line that started this. `false` in `.1` when there was no base.
    fn roll_back(
        &mut self,
        engine: &mut CombatEngine,
        roster: &mut RosterModule,
    ) -> (Vec<i64>, bool) {
        let Some((base_engine, base_roster)) = self.base.take() else {
            return (Vec::new(), false);
        };
        *engine = base_engine;
        *roster = base_roster;
        let mut lost = Vec::new();
        for (ev, live) in std::mem::take(&mut self.events) {
            if !guarded(|| fold_one(engine, roster, &ev, live)) {
                lost.push(ev.ts());
            }
        }
        self.rebase(engine, roster);
        (lost, true)
    }
}

/// What one journalled event is taken to cost. An estimate, and a generous one: the struct, an
/// allowance for the payload's own allocations, and the raw line twice over.
fn event_bytes(ev: &Event<'_>) -> usize {
    std::mem::size_of::<Event<'static>>() + 256 + 2 * ev.raw().len()
}

/// REPLACE THIS THREAD'S PANIC OUTPUT WITH ONE FIXED LINE, once per process.
///
/// The default hook prints the panic's message, and a message can quote the log line it failed on.
/// The engine's stderr is what the app keeps as a failure's `detail`, so on this thread the hook
/// prints where it happened - a source location, which is code - and nothing else. Every other
/// thread keeps whatever hook was installed before (the engine binary installs the same rule).
fn quiet_lane_panics() {
    static INSTALL: Once = Once::new();
    INSTALL.call_once(|| {
        let previous = std::panic::take_hook();
        std::panic::set_hook(Box::new(move |info| {
            if thread::current().name() == Some(LANE_THREAD) {
                // A log with thousands of bad lines must not print thousands of these: the first few
                // say where, one more says the rest are counted, then silence.
                static SAID: AtomicU32 = AtomicU32::new(0);
                let n = SAID.fetch_add(1, Ordering::Relaxed);
                if n > LANE_PANIC_LINES {
                    return;
                }
                let at = info
                    .location()
                    .map(|l| format!(" at {}:{}", l.file(), l.line()))
                    .unwrap_or_default();
                let line = if n == LANE_PANIC_LINES {
                    "the combat lane is skipping more lines it could not fold; further ones are counted, not printed".to_owned()
                } else {
                    format!("the combat lane skipped a line it could not fold{at} (message withheld)")
                };
                let _ = writeln!(std::io::stderr(), "{line}");
            } else {
                previous(info);
            }
        }));
    });
}

/// The health, locked. A poisoned lock is read through: it is plain counters.
fn lock_health(health: &Mutex<LaneHealth>) -> MutexGuard<'_, LaneHealth> {
    health
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner)
}

/// Run one unit of work under `catch_unwind`; `false` when it panicked. The payload is dropped
/// unread - see the header.
fn guarded(work: impl FnOnce()) -> bool {
    catch_unwind(AssertUnwindSafe(work)).is_ok()
}

/// One event, as `Fold::observe` delivers it: the roster first, then the engine reads it.
fn fold_one(engine: &mut CombatEngine, roster: &mut RosterModule, ev: &Event<'_>, live: bool) {
    roster.on_event(ev, live);
    // The tests' panicking LINE: folded into the roster and half-way into the engine's world before
    // it panics, which is exactly the half-update the journal exists to undo.
    #[cfg(test)]
    if ev.raw() == tests::EXPLODING_RAW {
        engine.on_event(ev, live, Some(&*roster));
        panic!("a test line panicked mid-fold over `a log line`");
    }
    engine.on_event(ev, live, Some(&*roster));
}

/// Remember skipped lines by timestamp.
fn note_lines(health: &Mutex<LaneHealth>, stamps: &[i64], approximate: bool) {
    let mut h = lock_health(health);
    for &ts in stamps {
        h.line_count = h.line_count.saturating_add(1);
        if h.lines.len() < SKIPPED_LINES_CAP {
            h.lines.push(SkippedLine { ts, approximate });
        }
    }
}

/// Spend one rollback if the budget has one.
fn take_rollback(health: &Mutex<LaneHealth>) -> bool {
    let mut h = lock_health(health);
    if h.rollbacks >= ROLLBACK_BUDGET {
        return false;
    }
    h.rollbacks += 1;
    true
}

/// The lane thread: every message in order, the state locked only for the length of one message.
/// The state lock is taken OUTSIDE every guard, so a caught panic never poisons it.
fn run(
    state: &Mutex<LaneState>,
    rx: &Receiver<Msg>,
    health: &Mutex<LaneHealth>,
    mut journal: Journal,
) {
    while let Ok(msg) = rx.recv() {
        let mut guard = state
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        let LaneState { engine, roster } = &mut *guard;
        match msg {
            Msg::Fold(batch) => fold_batch(engine, roster, batch, health, &mut journal),
            Msg::Sync(done) => {
                let _dropped = done.send(());
            }
            other => apply_message(engine, roster, other, health, &mut journal),
        }
    }
}

/// One non-batch message, guarded; a panic rolls back (budget permitting) and is counted as a
/// skipped MESSAGE. Every such message re-bases the journal. A reset or a restore replaces the
/// fights the skipped lines were counted against, so it forgets them.
fn apply_message(
    engine: &mut CombatEngine,
    roster: &mut RosterModule,
    msg: Msg,
    health: &Mutex<LaneHealth>,
    journal: &mut Journal,
) {
    let replaces_fights = matches!(msg, Msg::Reset | Msg::Restore(..));
    if !guarded(|| apply(engine, roster, msg)) {
        lock_health(health).messages += 1;
        if take_rollback(health) {
            let (lost, _) = journal.roll_back(engine, roster);
            note_lines(health, &lost, false);
        }
    }
    if replaces_fights {
        lock_health(health).lines.clear();
    }
    journal.rebase(engine, roster);
}

/// One batch, one guard per event. A panicking line is rolled back (see [`Journal`]) while the
/// budget lasts and skipped without one after; every other line is journalled.
fn fold_batch(
    engine: &mut CombatEngine,
    roster: &mut RosterModule,
    batch: Vec<(Event<'static>, bool)>,
    health: &Mutex<LaneHealth>,
    journal: &mut Journal,
) {
    for (ev, live) in batch {
        if journal.full() {
            journal.rebase(engine, roster);
        }
        if guarded(|| fold_one(engine, roster, &ev, live)) {
            journal.record(ev, live);
            continue;
        }
        if take_rollback(health) {
            let (lost, rolled) = journal.roll_back(engine, roster);
            note_lines(health, &[ev.ts()], !rolled);
            note_lines(health, &lost, false);
        } else {
            // Past the budget: the lane carries on from whatever the panic left, the line is marked
            // approximate, and the journal stays as it was (no rollback will read it again).
            note_lines(health, &[ev.ts()], true);
        }
    }
}

/// Every message but a batch and a sync (which `run` answers itself).
fn apply(engine: &mut CombatEngine, roster: &mut RosterModule, msg: Msg) {
    match msg {
        Msg::Fold(_) | Msg::Sync(_) => {}
        Msg::Define(payload) => {
            if let Some(d) = roster.as_defines() {
                d.define(&payload);
            }
        }
        Msg::Reset => {
            roster.reset();
            engine.reset();
        }
        Msg::SetLive => engine.set_live(),
        Msg::Mark(at, reply) => {
            let _dropped = reply.send(engine.session_mark(at));
        }
        Msg::Restore(bytes, roster_bytes, reply) => {
            let roster_ok = roster_bytes.is_none_or(|b| roster.restore(&b));
            let _dropped = reply.send(roster_ok && engine.restore(&bytes));
        }
        #[cfg(test)]
        Msg::Explode => panic!("a test asked the lane to panic over `a log line`"),
    }
}

#[cfg(test)]
mod tests;
