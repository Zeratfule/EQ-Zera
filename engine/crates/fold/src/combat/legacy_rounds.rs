//! The legacy melee-rounds heuristic, kept beside the aggregate that folds it: per-second hit
//! buckets per skill while a fight folds, sealed into the hits-per-round histogram once it is
//! finished (EQ Zera, 2026-12-24: moved out of `aggregate.rs` when sealing was added).

use serde::{Deserialize, Serialize};
use std::collections::HashMap;

/// The legacy melee-rounds heuristic: `skill_lower` → (`floor(ts/1000)` → hits in that bucket).
///
/// The buckets are the only state; the hits-per-round histogram is derived at view time and not
/// cached back, because a view build may not write to the aggregate. `HashMap` and not `JsMap`
/// because `finalize_rounds` counts the values and never publishes an order.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct RoundsAccum {
    pub bucket: HashMap<String, HashMap<i64, i64>>,
    /// The histogram a finished fight keeps in place of its per-second buckets ([`RoundsAccum::seal`]).
    /// Empty on a fight still folding, and absent from a checkpoint that predates it.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub sealed: Vec<i64>,
}

impl RoundsAccum {
    /// Collapse the per-second buckets into the one histogram any view reads, for a fight that will
    /// fold nothing more. A long log holds tens of thousands of finished fights, and their buckets
    /// (one map entry per second per skill) were the heaviest thing in them.
    pub fn seal(&mut self) {
        if !self.bucket.is_empty() {
            self.sealed = finalize_rounds(self);
            self.bucket = HashMap::new();
        }
    }
}

pub(crate) fn accrue_round(r: &mut RoundsAccum, skill: &str, ts: i64) {
    let seconds = r.bucket.entry(skill.to_lowercase()).or_default();
    *seconds.entry(ts.div_euclid(1_000)).or_insert(0) += 1;
}

/// Collapse the in-progress buckets into the hits-per-round histogram. Read-only, so calling it at
/// snapshot or finalize is safe and repeatable.
pub fn finalize_rounds(r: &RoundsAccum) -> Vec<i64> {
    if r.bucket.is_empty() {
        return r.sealed.clone();
    }
    let mut hist: Vec<i64> = Vec::new();
    for seconds in r.bucket.values() {
        for &hits in seconds.values() {
            let idx = (hits - 1).max(0) as usize;
            if hist.len() <= idx {
                hist.resize(idx + 1, 0);
            }
            hist[idx] += 1;
        }
    }
    hist
}
