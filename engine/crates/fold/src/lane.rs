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
//! panic mid-event can leave a fight's totals half-updated, so the lane keeps a JOURNAL - a clone of
//! the engine and roster as of a recent moment, and every event folded since - and on a panic it
//! restores that clone and re-folds the journal without the bad line. The result is exactly the
//! fold of the log minus that one line: every other fight, before and after, is byte-identical to a
//! run that never saw it. The fight the line fell in is marked ([`CombatLane::skipped_in`]) so the
//! app can say "1 log line could not be read in this fight", and nothing else changes.
//!
//! WHAT THE JOURNAL COSTS, MEASURED (2026-12-02, a 71 MB concatenation of every fixture, release):
//! a clone of the end-of-fold engine is ~116 ms, and the journal re-bases every [`JOURNAL_MAX`]
//! events, so a full replay pays a handful of clones - see `JOURNAL_MAX` for the numbers. In the live
//! tail the journal re-bases on the same count, which at play rates is hours apart.
//!
//! AND NO PANIC TEXT LEAVES THIS FILE. A Rust panic can quote the string it failed on, and here that
//! string is a line out of somebody's log. The lane keeps no panic message at all, and the thread's
//! panic output is replaced by one fixed line (`quiet_lane_panics`), so the engine's stderr - which
//! the app keeps as a failure's `detail` - never carries one either.

use std::cell::RefCell;
use std::collections::HashMap;
use std::panic::{catch_unwind, AssertUnwindSafe};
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
/// The trade is clone cost against the replay a panic pays. MEASURED on a 71 MB log: a clone of
/// the end-of-fold engine is ~116 ms and the fold itself is ~7 s, so re-basing every 131,072 events
/// adds a few hundred milliseconds to a whole-log replay (a few percent), and the worst replay a
/// panic can cost is that many events - about a second, once, and only when a line actually panics.
pub const JOURNAL_MAX: usize = 131_072;
/// The lane thread's name. The panic hook keys on it (`quiet_lane_panics`).
const LANE_THREAD: &str = "zengine-combat";
/// The key a skipped line is ALSO counted under, beside its fight: the live zone aggregate, which
/// every line of the session folds into.
const ZONE_KEY: &str = "zone";

/// What the lane owns: the engine and its private roster.
pub struct LaneState {
    pub engine: CombatEngine,
    pub roster: RosterModule,
}

/// What the lane has had to skip, and whether it is still running, shared with its readers.
#[derive(Debug, Default)]
struct LaneHealth {
    /// Every line or message skipped because folding it panicked.
    skipped: u32,
    /// The same, by the fight that was open after the skip (and `ZONE_KEY`).
    by_fight: HashMap<String, u32>,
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
        quiet_lane_panics();
        let journal = Journal::from(&engine, &roster);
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

    /// How many lines (or messages) this lane has skipped because folding them panicked.
    pub fn skipped(&self) -> u32 {
        lock_health(&self.health).skipped
    }

    /// How many of those fell in the fight (or zone aggregate) with this id.
    pub fn skipped_in(&self, id: &str) -> u32 {
        lock_health(&self.health)
            .by_fight
            .get(id)
            .copied()
            .unwrap_or(0)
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
/// A panic restores the clones and re-folds the events, which is the fold of the log minus the line
/// that panicked - exact, because the fold is a pure function of its events and defines in order.
/// Every message that is not a batch (a define, a reset, going live, a mark, a restore) re-bases,
/// so the journal only ever has to replay EVENTS. Snapshot-time sweeps a reader runs between two
/// batches are not journalled: they age the model to "now", which the next read re-applies.
struct Journal {
    engine: CombatEngine,
    roster: RosterModule,
    events: Vec<(Event<'static>, bool)>,
}

impl Journal {
    fn from(engine: &CombatEngine, roster: &RosterModule) -> Self {
        Self {
            engine: engine.clone(),
            roster: roster.clone(),
            events: Vec::new(),
        }
    }

    fn rebase(&mut self, engine: &CombatEngine, roster: &RosterModule) {
        *self = Self::from(engine, roster);
    }

    /// Put the state back to the base and re-fold every journalled event. An event that panics on
    /// the replay (it should not: it did not the first time) is dropped from the journal too, so the
    /// journal stays exactly the events the state holds.
    fn roll_back(&mut self, engine: &mut CombatEngine, roster: &mut RosterModule) -> u32 {
        *engine = self.engine.clone();
        *roster = self.roster.clone();
        let before = self.events.len();
        self.events
            .retain(|(ev, live)| guarded(|| fold_one(engine, roster, ev, *live)));
        u32::try_from(before - self.events.len()).unwrap_or(u32::MAX)
    }
}

/// REPLACE THIS THREAD'S PANIC OUTPUT WITH ONE FIXED LINE, once per process.
///
/// The default hook prints the panic's message, and a message can quote the log line it failed on.
/// The engine's stderr is what the app keeps as a failure's `detail` (and shows on a card, and
/// files in a report), so on this thread the hook prints where it happened - a source location,
/// which is code - and nothing else. Every other thread keeps whatever hook was installed before.
fn quiet_lane_panics() {
    static INSTALL: Once = Once::new();
    INSTALL.call_once(|| {
        let previous = std::panic::take_hook();
        std::panic::set_hook(Box::new(move |info| {
            if thread::current().name() == Some(LANE_THREAD) {
                let at = info
                    .location()
                    .map(|l| format!(" at {}:{}", l.file(), l.line()))
                    .unwrap_or_default();
                eprintln!(
                    "the combat lane skipped a line it could not fold{at} (message withheld)"
                );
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

/// Run one unit of work under `catch_unwind`; `false` when it panicked. The panic's payload is
/// dropped unread - see the header.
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

/// Count `n` skipped lines against the fight that is open now (and the zone aggregate).
fn note_skipped(health: &Mutex<LaneHealth>, engine: &CombatEngine, n: u32) {
    if n == 0 {
        return;
    }
    let mut h = lock_health(health);
    h.skipped = h.skipped.saturating_add(n);
    if let Some(id) = engine.open_fight_id() {
        *h.by_fight.entry(id).or_default() += n;
    }
    *h.by_fight.entry(ZONE_KEY.to_owned()).or_default() += n;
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
            other => {
                if !guarded(|| apply(engine, roster, other)) {
                    let lost = journal.roll_back(engine, roster);
                    note_skipped(health, engine, lost.saturating_add(1));
                }
                journal.rebase(engine, roster);
            }
        }
    }
}

/// One batch, one guard per event. A panicking event is rolled back (see [`Journal`]) and skipped;
/// every other one is journalled.
fn fold_batch(
    engine: &mut CombatEngine,
    roster: &mut RosterModule,
    batch: Vec<(Event<'static>, bool)>,
    health: &Mutex<LaneHealth>,
    journal: &mut Journal,
) {
    if journal.events.len() >= JOURNAL_MAX {
        journal.rebase(engine, roster);
    }
    for (ev, live) in batch {
        if guarded(|| fold_one(engine, roster, &ev, live)) {
            journal.events.push((ev, live));
        } else {
            let lost = journal.roll_back(engine, roster);
            note_skipped(health, engine, lost.saturating_add(1));
        }
    }
}

/// Every message but a batch and a sync.
fn apply(engine: &mut CombatEngine, roster: &mut RosterModule, msg: Msg) {
    match msg {
        Msg::Fold(_) => {}
        Msg::Sync(done) => {
            let _dropped = done.send(());
        }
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
