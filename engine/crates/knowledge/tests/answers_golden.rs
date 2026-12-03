//! EVERY ANSWER THE CORPUS GIVES, written out for a before/after comparison (perf plan 2026-12-03,
//! E4: the corpus changed how it HOLDS its records, and must not change one answer).
//!
//!     KNOWLEDGE_ANSWERS_OUT=<file> cargo test -p knowledge --release --test answers_golden -- --ignored
//!
//! writes one line per question: `knowledge.item` for every item the committed DB holds (asked by
//! its own name, its page title and its key), `knowledge.mob` for every catalog mob (and whether it
//! is known, and its identity keys), and `knowledge.search` for every distinct three-letter prefix
//! of every name, in every domain. Two runs compare with `cmp`. Ignored by default: it asks ~60,000
//! questions, and its output is a comparison artifact, not an assertion.

use std::collections::BTreeSet;
use std::io::Write;

use fold::knowledge::{Knowledge, NoOwnLoot};
use knowledge::Corpus;
use serde_json::Value;

const ITEMS: &str = include_str!("../../../../src/main/data/items.json");
const MOBS: &str = include_str!("../../../../src/renderer/src/data/eqlegends/mobs.json");
const QUESTS: &str = include_str!("../../../../src/renderer/src/data/eqlegends/quests.json");

fn names() -> (Vec<String>, Vec<String>, BTreeSet<String>) {
    let items: Value = serde_json::from_str(ITEMS).expect("items.json");
    let mut item_names = Vec::new();
    for (key, entry) in items["items"].as_object().into_iter().flatten() {
        item_names.push(key.clone());
        for field in ["name", "page"] {
            if let Some(n) = entry[field].as_str() {
                item_names.push(n.to_owned());
            }
        }
    }
    let mobs: Value = serde_json::from_str(MOBS).expect("mobs.json");
    let mut mob_names = Vec::new();
    for m in mobs["mobs"].as_array().into_iter().flatten() {
        for field in ["name", "page"] {
            if let Some(n) = m[field].as_str() {
                mob_names.push(n.to_owned());
            }
        }
    }
    let quests: Value = serde_json::from_str(QUESTS).expect("quests.json");
    let quest_names = quests["quests"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|q| q["name"].as_str().map(str::to_owned));
    let mut prefixes = BTreeSet::new();
    for n in item_names
        .iter()
        .chain(&mob_names)
        .cloned()
        .chain(quest_names)
    {
        prefixes.insert(n.to_lowercase().chars().take(3).collect::<String>());
    }
    (item_names, mob_names, prefixes)
}

#[test]
#[ignore = "writes every answer to KNOWLEDGE_ANSWERS_OUT for a before/after comparison"]
fn every_answer_the_corpus_gives() {
    let Ok(out) = std::env::var("KNOWLEDGE_ANSWERS_OUT") else {
        return;
    };
    let mut w = std::io::BufWriter::new(std::fs::File::create(out).expect("the output file"));
    let corpus = Corpus::new();
    let (items, mobs, prefixes) = names();
    for name in &items {
        let a = corpus.item(name);
        writeln!(w, "item\t{name}\t{}\t{}", a.found, a.record).expect("write");
    }
    for name in &mobs {
        let a = corpus.mob(name, &NoOwnLoot);
        let known = corpus.known_mob(name);
        let keys = corpus.identity_keys(name);
        writeln!(
            w,
            "mob\t{name}\t{}\t{known}\t{keys:?}\t{}",
            a.found, a.record
        )
        .expect("write");
    }
    for q in &prefixes {
        for domain in [
            None,
            Some("item"),
            Some("mob"),
            Some("quest"),
            Some("spell"),
        ] {
            let r = corpus.search(q, domain, Some(100));
            writeln!(w, "search\t{q}\t{domain:?}\t{r}").expect("write");
        }
    }
    let misses = corpus.take_misses();
    writeln!(w, "misses\t{}", misses.len()).expect("write");
    w.flush().expect("flush");
}
