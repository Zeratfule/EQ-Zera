//! THE CORPUS'S HEAP, MEASURED EXACTLY, AND HELD TO A BUDGET (perf plan 2026-12-03, E4).
//!
//! The committed corpora are `include_str!`d into the binary. Held as `serde_json::Value` trees they
//! cost ~100 MB of heap once touched; held as the binary's own bytes, indexed, and parsed per
//! lookup, they cost a few. A counting allocator (this test binary's own, so nothing that ships
//! links it) reads the live heap before and after every index is built, and the budget fails a
//! change that puts the trees back.
//!
//! ONE test in this file, on purpose: the counter is process-wide, and a second test running on
//! another thread would be counted too.

use std::alloc::{GlobalAlloc, Layout, System};
use std::sync::atomic::{AtomicUsize, Ordering};

use fold::knowledge::{Knowledge, NoOwnLoot};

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

/// The most the whole corpus may hold once every index is built. MEASURED 2026-12-03 with this
/// test (allocator bytes are deterministic): 110.7 MB as `Value` trees before, 12.5 MB after. The
/// budget sits ~30% above the measurement, so a re-scrape that grows the data passes and a change
/// that brings the trees back fails by a mile.
const BUDGET_BYTES: usize = 16 << 20;

#[test]
fn the_corpus_stays_compact_once_every_index_is_built() {
    let before = LIVE.load(Ordering::Relaxed);
    let corpus = knowledge::Corpus::new();
    // Every lazily built index: items and the local quest sources (an item lookup), the mob
    // catalog and its quest cross-ref (a mob lookup), and the search lists (one search per domain).
    assert!(corpus.item("Cloak of Flames").found);
    let _mob = corpus.mob("a fire beetle", &NoOwnLoot);
    let _hits = corpus.search("fla", None, Some(100));
    let held = LIVE.load(Ordering::Relaxed).saturating_sub(before);
    println!(
        "the corpus holds {:.1} MB once touched",
        held as f64 / 1_048_576.0
    );
    assert!(
        held < BUDGET_BYTES,
        "the knowledge corpus holds {held} bytes, over its {BUDGET_BYTES}-byte budget"
    );
    drop(corpus);
}
