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
//! A PANIC IN THE ENGINE COSTS ONE EVENT, NEVER THE METER (a v1.31.0 report: "it just spins on
//! reading logs, only the combat side"). This thread used to have no guard at all, and a panic on
//! it failed in the worst possible way: the thread died, every later `send` was dropped in silence,
//! `SetLive` never arrived, and `with` went on serving the engine exactly as it stood at the panic -
//! `hydrating: true` for good, while every other module (folded on the ingest thread) carried on.
//! The app drew that as "Reading log..." for the rest of the session, and for every launch after,
//! because a re-fold reaches the same line. So every message is folded under `catch_unwind` now: a
//! panicking event is skipped and counted, the next one is folded, and after [`PANIC_BUDGET`] of
//! them the lane STOPS and says so through [`CombatLane::fault`], which the engine turns into a
//! stated refusal rather than a meter that looks like it is still loading.

use std::cell::RefCell;
use std::panic::{catch_unwind, AssertUnwindSafe};
use std::sync::mpsc::{sync_channel, Receiver, SyncSender};
use std::sync::{Arc, Mutex, MutexGuard};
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
/// How many panicking messages the lane survives before it stops folding. More than one, because a
/// single malformed line should cost that line and nothing else; few enough that an engine whose
/// state has gone bad cannot print a panic per event for the rest of a session.
pub const PANIC_BUDGET: u32 = 8;
/// The longest panic message a fault carries. It ends up in a dev log and on an error card.
const FAULT_DETAIL_MAX: usize = 200;

/// What the lane owns: the engine and its private roster.
pub struct LaneState {
    pub engine: CombatEngine,
    pub roster: RosterModule,
}

/// What has gone wrong on the lane, shared between the lane thread and its readers.
#[derive(Debug, Default)]
struct LaneFault {
    /// Panics caught so far.
    panics: u32,
    /// The last panic's message, bounded.
    last: Option<String>,
    /// The lane has stopped folding: the budget is spent, or its thread is gone.
    stopped: bool,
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
    fault: Arc<Mutex<LaneFault>>,
}

impl CombatLane {
    /// Start the lane around an engine and the roster it will read. The engine is expected reset
    /// and named already, exactly as `Fold::with_combat` expects it.
    pub fn start(engine: CombatEngine, roster: RosterModule) -> Self {
        let state = Arc::new(Mutex::new(LaneState { engine, roster }));
        let fault = Arc::new(Mutex::new(LaneFault::default()));
        let (tx, rx) = sync_channel::<Msg>(IN_FLIGHT);
        let worker = Arc::clone(&state);
        let worker_fault = Arc::clone(&fault);
        // A thread that could not be started leaves every send failing, and `send` turns the first
        // failure into a stated fault - so a lane with no thread says so rather than serving an
        // engine that never folded anything.
        let _handle = thread::Builder::new()
            .name("zengine-combat".to_owned())
            .spawn(move || run(&worker, &rx, &worker_fault));
        Self {
            tx,
            state,
            buf: RefCell::new(Vec::with_capacity(BATCH)),
            fault,
        }
    }

    /// WHY THIS LANE CAN NO LONGER ANSWER, or `None` while it can. `Some` once the lane has stopped
    /// folding - its panic budget is spent, or its thread is gone - because from then on the
    /// engine's state is frozen wherever it stopped and every answer read off it would be stale
    /// (typically still `hydrating`, which a meter draws as loading). Panics inside the budget are
    /// not a fault: the lane skipped those events and is still folding.
    pub fn fault(&self) -> Option<String> {
        let f = lock_fault(&self.fault);
        if !f.stopped {
            return None;
        }
        Some(match &f.last {
            Some(last) => format!(
                "the combat engine stopped after {} internal error(s); the last was: {last}",
                f.panics
            ),
            None => "the combat engine's thread is gone".to_owned(),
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
            lock_fault(&self.fault).stopped = true;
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

/// The fault, locked. A poisoned lock is read through: the fault is plain data, and the panic that
/// could have poisoned it is the very thing it records.
fn lock_fault(fault: &Mutex<LaneFault>) -> MutexGuard<'_, LaneFault> {
    fault
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner)
}

/// The text a panic was raised with, bounded. A payload that is not a string says so.
fn panic_text(payload: &(dyn std::any::Any + Send)) -> String {
    let text = payload
        .downcast_ref::<&str>()
        .map(|s| (*s).to_owned())
        .or_else(|| payload.downcast_ref::<String>().cloned())
        .unwrap_or_else(|| "a panic with no message".to_owned());
    text.chars().take(FAULT_DETAIL_MAX).collect()
}

/// Run one unit of work under `catch_unwind`. `false` when it panicked, after counting the panic
/// and - once the budget is spent - stopping the lane.
fn guarded(fault: &Mutex<LaneFault>, work: impl FnOnce()) -> bool {
    let Err(payload) = catch_unwind(AssertUnwindSafe(work)) else {
        return true;
    };
    let mut f = lock_fault(fault);
    f.panics = f.panics.saturating_add(1);
    f.last = Some(panic_text(&*payload));
    if f.panics >= PANIC_BUDGET {
        f.stopped = true;
    }
    false
}

/// Is the lane still folding?
fn folding(fault: &Mutex<LaneFault>) -> bool {
    !lock_fault(fault).stopped
}

/// The lane thread: every message in order, the state locked only for the length of one message.
///
/// The state lock is taken OUTSIDE the guard, so a caught panic never poisons it. Once the lane has
/// stopped, messages are still received - so no sender blocks on a full channel - and every reply
/// that is owed is still sent, but nothing is folded: the state stays where the last good event
/// left it, and [`CombatLane::fault`] says so.
fn run(state: &Mutex<LaneState>, rx: &Receiver<Msg>, fault: &Mutex<LaneFault>) {
    while let Ok(msg) = rx.recv() {
        let mut guard = state
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        let LaneState { engine, roster } = &mut *guard;
        if !folding(fault) {
            refuse(msg);
            continue;
        }
        match msg {
            Msg::Fold(batch) => fold_batch(engine, roster, &batch, fault),
            other => {
                let _survived = guarded(fault, || apply(engine, roster, other));
            }
        }
    }
}

/// One batch, one guard per EVENT: a panicking line costs that line, not the 2,047 beside it.
fn fold_batch(
    engine: &mut CombatEngine,
    roster: &mut RosterModule,
    batch: &[(Event<'static>, bool)],
    fault: &Mutex<LaneFault>,
) {
    for (ev, live) in batch {
        let survived = guarded(fault, || {
            // The roster first, then the engine reads it - the order `Fold::observe` keeps (the
            // modules take the line before the engine does).
            roster.on_event(ev, *live);
            engine.on_event(ev, *live, Some(&*roster));
        });
        if !survived && !folding(fault) {
            return;
        }
    }
}

/// Every message but a batch, which [`fold_batch`] guards one event at a time.
fn apply(engine: &mut CombatEngine, roster: &mut RosterModule, msg: Msg) {
    match msg {
        Msg::Fold(_) => {}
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
        Msg::Sync(done) => {
            let _dropped = done.send(());
        }
        Msg::Restore(bytes, roster_bytes, reply) => {
            let roster_ok = roster_bytes.is_none_or(|b| roster.restore(&b));
            let _dropped = reply.send(roster_ok && engine.restore(&bytes));
        }
        #[cfg(test)]
        Msg::Explode => panic!("a test asked the lane to panic"),
    }
}

/// A stopped lane's answer to every message: whatever reply is owed, with nothing folded.
fn refuse(msg: Msg) {
    match msg {
        Msg::Mark(_, reply) | Msg::Restore(_, _, reply) => {
            let _dropped = reply.send(false);
        }
        Msg::Sync(done) => {
            let _dropped = done.send(());
        }
        _ => {}
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::combat::SnapshotOpts;

    fn lane() -> CombatLane {
        let mut engine = CombatEngine::new();
        engine.reset();
        engine.set_player_name("Primitive");
        CombatLane::start(engine, RosterModule::new(Some("Primitive")))
    }

    fn hit(seq: i64, ts: i64) -> Event<'static> {
        let line = format!(
            r#"{{"kind":"damage","seq":{seq},"ts":{ts},"raw":"r","attacker":"You","target":"a bat","amount":10,"dtype":"melee","skill":"slash","crit":false}}"#
        );
        Event::from_json(&line).expect("a JSON object")
    }

    fn hydrating(lane: &CombatLane) -> bool {
        lane.with(|e, r| e.snapshot(0, &SnapshotOpts::full(), Some(r)))["hydrating"]
            .as_bool()
            .expect("a boolean")
    }

    /// THE REPORT, held: one panic on the lane used to kill its thread, swallow `SetLive`, and leave
    /// the meter `hydrating` for good. Now the panic costs that message and the lane goes live.
    #[test]
    fn a_panic_on_the_lane_does_not_strand_the_meter_hydrating() {
        let lane = lane();
        lane.push(&hit(0, 1_000), false);
        lane.flush();
        lane.send(Msg::Explode);
        lane.push(&hit(1, 2_000), false);
        lane.set_live();
        assert!(
            !hydrating(&lane),
            "SetLive reached the engine after the panic"
        );
        assert_eq!(
            lane.fault(),
            None,
            "one panic is inside the budget, so it is not a fault"
        );
        let snap = lane.with(|e, r| e.snapshot(2_000, &SnapshotOpts::full(), Some(r)));
        assert_eq!(
            snap["segments"][0]["total"],
            serde_json::json!(20),
            "both hits either side of it were folded"
        );
    }

    /// …and an engine that keeps panicking stops, and SAYS so, rather than folding on in silence
    /// or serving a frozen state as if it were loading.
    #[test]
    fn a_lane_that_spends_its_budget_stops_and_states_a_fault() {
        let lane = lane();
        for _ in 0..PANIC_BUDGET {
            lane.send(Msg::Explode);
        }
        lane.set_live();
        // `with` drains the lane first, so the fault below is read after every message landed.
        assert!(
            hydrating(&lane),
            "a stopped lane folds nothing, SetLive included"
        );
        let fault = lane
            .fault()
            .expect("the budget is spent, so the lane has stopped");
        assert!(fault.contains("a test asked the lane to panic"), "{fault}");
        assert!(
            !lane.session_mark(0),
            "every owed reply is still sent, as a refusal"
        );
    }
}
