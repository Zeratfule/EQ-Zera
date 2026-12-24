//! `JsMap` — a string-keyed map that iterates in insertion order, because JavaScript's maps do.
//!
//! Several ported modules turn a map into an array at snapshot time (`[...map.values()]`), so the
//! iteration order is the serialized array's order, and array order is a claim the comparator
//! checks. A `HashMap` would randomize it and a `BTreeMap` would sort it.
//!
//! The two JS rules it reproduces: `set` on a present key keeps its original position, and `delete`
//! removes one entry and leaves the rest in order.
//!
//! Removal is O(n) on purpose. Only `spellSets` deletes and its maps hold a couple of dozen
//! entries; every large map here is insert-and-update only, so a structure with cheap deletion
//! would cost an indirection on the hot path to buy nothing.
//!
//! Insertion order does not survive serialization — `serde_json`'s `Map` sorts the keys — and that
//! is fine rather than a bug to fix: parity is deep equality, under which object key order is not a
//! claim. What the order is load-bearing for is the arrays derived from `values()`, and those are
//! built before serialization.
//!
//! THE INDEX IS BUILT ONLY FOR A MAP THAT GROWS PAST `INDEX_AFTER` ENTRIES (EQ Zera, 2026-12-24).
//! Almost every map here is tiny: a fight's per-skill and per-category rows, a source's modifier
//! tallies, a round lane's pending swings. The fold holds about a million of them on a long log, and
//! each used to carry a `HashMap` index with a second owned copy of every key, which cost more than
//! the rows themselves (a 1.24 GB log: about 1 GB of fold heap). A small map now finds a key by
//! walking its entries, which for a handful of short strings is also faster than hashing; the index
//! appears the moment a map passes the threshold and is kept complete from then on. Iteration order,
//! lookups and serialization are unchanged: the entries vector was always the truth.

use std::collections::HashMap;

/// Past this many entries a map builds its hash index; at or below it a lookup walks the entries.
const INDEX_AFTER: usize = 8;

#[derive(Debug, Clone)]
pub struct JsMap<V> {
    entries: Vec<(String, V)>,
    /// Empty while the map is small. Once `entries` has grown past [`INDEX_AFTER`] it is complete
    /// (every key, mapped to its position) and stays complete through inserts and removals.
    at: HashMap<String, usize>,
}

impl<V> Default for JsMap<V> {
    fn default() -> Self {
        Self::new()
    }
}

impl<V> JsMap<V> {
    pub fn new() -> Self {
        JsMap {
            entries: Vec::new(),
            at: HashMap::new(),
        }
    }

    pub fn clear(&mut self) {
        self.entries.clear();
        self.at = HashMap::new();
    }

    pub fn len(&self) -> usize {
        self.entries.len()
    }

    pub fn is_empty(&self) -> bool {
        self.entries.is_empty()
    }

    /// The position of `key`, through the index when there is one and by a walk when there is not.
    fn find(&self, key: &str) -> Option<usize> {
        if self.at.is_empty() {
            self.entries.iter().position(|(k, _)| k == key)
        } else {
            self.at.get(key).copied()
        }
    }

    /// Append a key known to be absent, building or extending the index as the size requires.
    fn push(&mut self, key: String, value: V) -> usize {
        let i = self.entries.len();
        if !self.at.is_empty() {
            self.at.insert(key.clone(), i);
        }
        self.entries.push((key, value));
        if self.at.is_empty() && self.entries.len() > INDEX_AFTER {
            self.at = self
                .entries
                .iter()
                .enumerate()
                .map(|(j, (k, _))| (k.clone(), j))
                .collect();
        }
        i
    }

    pub fn contains_key(&self, key: &str) -> bool {
        self.find(key).is_some()
    }

    pub fn get(&self, key: &str) -> Option<&V> {
        self.find(key).map(|i| &self.entries[i].1)
    }

    pub fn get_mut(&mut self, key: &str) -> Option<&mut V> {
        match self.find(key) {
            Some(i) => Some(&mut self.entries[i].1),
            None => None,
        }
    }

    /// The row for `key`, made by `make` and appended when absent - one lookup, where the
    /// `contains_key` / `insert` / `get_mut` spelling the fold used on every hit paid three, and an
    /// owned key only on the miss (Z Engine, 2026-09-06).
    pub fn get_or_insert_with(&mut self, key: &str, make: impl FnOnce() -> V) -> &mut V {
        let i = match self.find(key) {
            Some(i) => i,
            None => self.push(key.to_string(), make()),
        };
        &mut self.entries[i].1
    }

    /// `map.set(k, v)` — an existing key keeps its position, a new one appends.
    pub fn insert(&mut self, key: String, value: V) {
        match self.find(&key) {
            Some(i) => self.entries[i].1 = value,
            None => {
                self.push(key, value);
            }
        }
    }

    /// `map.delete(k)` — true when something was removed. See the header on the cost.
    pub fn remove(&mut self, key: &str) -> bool {
        let Some(i) = self.find(key) else {
            return false;
        };
        self.entries.remove(i);
        if !self.at.is_empty() {
            self.at.remove(key);
            for slot in self.at.values_mut() {
                if *slot > i {
                    *slot -= 1;
                }
            }
        }
        true
    }

    pub fn iter(&self) -> impl Iterator<Item = (&str, &V)> {
        self.entries.iter().map(|(k, v)| (k.as_str(), v))
    }

    pub fn values(&self) -> impl Iterator<Item = &V> {
        self.entries.iter().map(|(_, v)| v)
    }

    /// A walk that writes to every value without touching the keys.
    pub fn values_mut(&mut self) -> impl Iterator<Item = &mut V> {
        self.entries.iter_mut().map(|(_, v)| v)
    }

    /// The keys in insertion order — the LRU order the respawn module's history evicts from.
    pub fn keys(&self) -> impl Iterator<Item = &str> {
        self.entries.iter().map(|(k, _)| k.as_str())
    }

    /// `[...map.values()]` — the values, owned, in insertion order, which is a published claim
    /// wherever a map becomes an array.
    pub fn into_values(self) -> Vec<V> {
        self.entries.into_iter().map(|(_, v)| v).collect()
    }
}

impl<'de, V: serde::Deserialize<'de>> serde::Deserialize<'de> for JsMap<V> {
    /// The mirror of `Serialize`: a map, in order, rebuilt through `insert` so the index and
    /// the entries agree - the fold checkpoint's road (checkpoint.rs).
    fn deserialize<D: serde::Deserializer<'de>>(d: D) -> Result<Self, D::Error> {
        struct Visitor<V>(std::marker::PhantomData<V>);
        impl<'de, V: serde::Deserialize<'de>> serde::de::Visitor<'de> for Visitor<V> {
            type Value = JsMap<V>;
            fn expecting(&self, f: &mut std::fmt::Formatter) -> std::fmt::Result {
                f.write_str("a map in insertion order")
            }
            fn visit_map<A: serde::de::MapAccess<'de>>(
                self,
                mut a: A,
            ) -> Result<JsMap<V>, A::Error> {
                let mut out = JsMap::new();
                while let Some((k, v)) = a.next_entry::<String, V>()? {
                    out.insert(k, v);
                }
                Ok(out)
            }
        }
        d.deserialize_map(Visitor(std::marker::PhantomData))
    }
}

impl<V: serde::Serialize> serde::Serialize for JsMap<V> {
    fn serialize<S: serde::Serializer>(&self, s: S) -> Result<S::Ok, S::Error> {
        use serde::ser::SerializeMap;
        let mut m = s.serialize_map(Some(self.entries.len()))?;
        for (k, v) in &self.entries {
            m.serialize_entry(k, v)?;
        }
        m.end()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_reinsert_keeps_its_place_and_a_delete_closes_the_gap() {
        let mut m: JsMap<i32> = JsMap::new();
        m.insert("a".into(), 1);
        m.insert("b".into(), 2);
        m.insert("c".into(), 3);
        m.insert("a".into(), 9);
        assert_eq!(m.values().copied().collect::<Vec<_>>(), vec![9, 2, 3]);
        assert!(m.remove("b"));
        assert!(!m.remove("b"));
        assert_eq!(m.values().copied().collect::<Vec<_>>(), vec![9, 3]);
        assert_eq!(m.get("c"), Some(&3));
        m.insert("b".into(), 4);
        assert_eq!(m.values().copied().collect::<Vec<_>>(), vec![9, 3, 4]);
    }

    #[test]
    fn a_map_that_crosses_the_index_threshold_answers_the_same_both_sides_of_it() {
        let mut m: JsMap<usize> = JsMap::new();
        for n in 0..40 {
            m.insert(format!("k{n}"), n);
            for k in 0..=n {
                assert_eq!(m.get(&format!("k{k}")), Some(&k));
            }
            assert!(!m.contains_key("absent"));
        }
        assert!(m.remove("k3"));
        assert_eq!(m.get("k4"), Some(&4));
        *m.get_or_insert_with("k5", || 0) += 100;
        assert_eq!(m.get("k5"), Some(&105));
        assert_eq!(m.keys().nth(3), Some("k4"));
        let mut small: JsMap<usize> = JsMap::new();
        small.insert("a".into(), 1);
        small.insert("b".into(), 2);
        assert!(small.remove("a"));
        assert_eq!(small.get("b"), Some(&2));
        assert_eq!(small.len(), 1);
    }
}
