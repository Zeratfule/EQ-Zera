//! `module.snapshot`'s question: which module, and optionally WHICH PART of its state.
//!
//! The projection exists for one reader (perf plan E2, 2026-12-03). The phone link polls `buffs` for
//! its `active` list, and a whole `buffs` answer also builds the message-overlay diagnostics: 1.6 MB
//! of JSON and about 60 ms of the ingest thread per ask on a season-long log, every half second,
//! for a field the phone never reads. With `only: ["active"]` the fold answers from
//! `BuffsModule::active_buffs` directly and the overlay is never built.
//!
//! The rule for every other module is the generic one: build the whole state, then keep the named
//! top-level keys. Same bytes for the keys kept, same `seq`, so a cursor compares exactly as it
//! would against the whole answer. A non-object state (`loot` is an array) is answered whole, and an
//! empty `only` is the whole state, which is what every other reader asks for.

use crate::ingest::ModuleSnapshot;

/// The cap on projected keys. More than any state has top-level fields; a longer list is clamped
/// rather than refused, because the extra names could only ever be keys that are absent anyway.
const MAX_KEYS: usize = 16;

/// One `module.snapshot` question, as the ingest thread receives it.
pub struct ModuleQuery {
    /// The module id the client named.
    pub id: String,
    /// The top-level keys to keep. Empty means the whole state.
    pub only: Vec<String>,
}

impl ModuleQuery {
    /// The question for `id`, keeping at most [`MAX_KEYS`] of `only`.
    #[must_use]
    pub fn new(id: &str, mut only: Vec<String>) -> Self {
        only.truncate(MAX_KEYS);
        Self {
            id: id.to_owned(),
            only,
        }
    }

    /// The buffs fast path's question: `buffs`, projected to exactly its `active` list.
    #[must_use]
    pub fn is_buffs_active(&self) -> bool {
        self.id == "buffs" && self.only.len() == 1 && self.only[0] == "active"
    }

    /// Keep only the named top-level keys of an object state. See the module header.
    #[must_use]
    pub fn project(&self, mut snapshot: ModuleSnapshot) -> ModuleSnapshot {
        if self.only.is_empty() {
            return snapshot;
        }
        if let serde_json::Value::Object(map) = &mut snapshot.state {
            map.retain(|key, _| self.only.iter().any(|k| k == key));
        }
        snapshot
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn snap(state: serde_json::Value) -> ModuleSnapshot {
        ModuleSnapshot { seq: 7, state }
    }

    #[test]
    fn an_empty_projection_is_the_whole_state() {
        let q = ModuleQuery::new("kills", Vec::new());
        let out = q.project(snap(json!({"a": 1, "b": 2})));
        assert_eq!(out.state, json!({"a": 1, "b": 2}));
        assert_eq!(out.seq, 7);
    }

    #[test]
    fn a_projection_keeps_only_the_named_keys_and_the_seq() {
        let q = ModuleQuery::new("buffs", vec!["active".into(), "absent".into()]);
        let out = q.project(snap(
            json!({"active": [1], "stats": {}, "overlay": {"x": 1}}),
        ));
        assert_eq!(out.state, json!({"active": [1]}));
        assert_eq!(out.seq, 7);
    }

    #[test]
    fn a_non_object_state_is_answered_whole() {
        let q = ModuleQuery::new("loot", vec!["active".into()]);
        assert_eq!(q.project(snap(json!([1, 2]))).state, json!([1, 2]));
    }

    #[test]
    fn only_the_exact_buffs_active_question_takes_the_fast_path() {
        assert!(ModuleQuery::new("buffs", vec!["active".into()]).is_buffs_active());
        assert!(!ModuleQuery::new("buffs", Vec::new()).is_buffs_active());
        assert!(
            !ModuleQuery::new("buffs", vec!["active".into(), "stats".into()]).is_buffs_active()
        );
        assert!(!ModuleQuery::new("buffTimers", vec!["active".into()]).is_buffs_active());
        assert_eq!(
            ModuleQuery::new("x", vec![String::new(); 40]).only.len(),
            MAX_KEYS
        );
    }
}
