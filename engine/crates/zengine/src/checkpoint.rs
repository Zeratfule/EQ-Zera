//! THE FOLD CHECKPOINT ON DISK (Z Engine, 2026-09-07): the engine's warm start.
//!
//! At the fold's landing - before the first beat, while the fold is still a pure function of the
//! bytes - the whole fold (`fold::checkpoint`) is written under the app's state directory, keyed
//! by everything it is a function of. At the next attach, a checkpoint whose key matches is put
//! onto the fresh fold and the scan starts at its byte offset instead of at zero. Nothing about
//! the fold's ANSWERS changes: `fold/tests/checkpoint_parity.rs` holds restore-and-continue to
//! byte-identity with a whole fold, and this file only decides WHEN a checkpoint may be used.
//!
//! THE KEY, every part of which must match or the fold is cold (`docs/plans/data-server.md`'s
//! rulings: invalidate by version, never patch):
//!   * the engine build (this binary's size and mtime, its crate version, the protocol version,
//!     the checkpoint format),
//!   * the inputs the fold is a function of besides the log: every held define, the persisted
//!     seeds AS THE FOLD READS THEM (every other character's resist and overlay buckets, and the
//!     buckets' order - never this character's own counts, which the seed discards and the engine
//!     rewrites every minute; see [`seeds_identity`]), the client's spell table's size and mtime,
//!     the resolved clock zone and the character,
//!   * the log itself: its path, and a hash of every byte up to the checkpoint's offset - a
//!     rolled, truncated or replaced log cannot match.
//!
//! THE FILE is one JSON header line followed by the parts' raw bytes, written temp + fsync +
//! rename like every other state file (`state.rs`). A checkpoint is rewritten at a landing only
//! when the log grew by `REWRITE_AFTER_BYTES` since the last one, so a quick relaunch does not pay
//! the serialization twice for nothing.
//!
//! Absent a state directory (every non-app client) nothing is read or written.

use std::fs::{self, File};
use std::hash::{Hash, Hasher};
use std::io::{self, BufRead, BufReader, Read, Write};
use std::path::{Path, PathBuf};

use fold::checkpoint::{FoldCheckpoint, ModulePart, FORMAT};
use serde::{Deserialize, Serialize};

use crate::ingest::EventSink;
use crate::spawn::DIAGNOSTIC_PREFIX;

/// A landing rewrites the checkpoint only when this many bytes were folded past the last one.
const REWRITE_AFTER_BYTES: u64 = 4 << 20;
const DIR: &str = "checkpoints";
const HASH_CHUNK: usize = 1 << 20;

/// What the checkpoint's key is computed from.
pub struct Ctx {
    pub log: PathBuf,
    /// The other logs merged into this fold, in the order they were opened (`crate::sources`).
    pub also: Vec<PathBuf>,
    pub state_dir: Option<PathBuf>,
    pub defines: Vec<(String, serde_json::Value)>,
    pub zone: String,
    pub character: Option<String>,
    /// The bucket this fold files its own observations under (`foldsink::source_key_of`), which
    /// the seed discards - see [`seeds_identity`].
    pub source_key: String,
}

impl Ctx {
    /// The key's inputs as `ingest::run` has them at the attach: the log and state directory,
    /// every held define, the resolved zone and the character.
    pub fn for_attach(
        attach: &crate::sources::Attach,
        world: &crate::world::World,
        zone: &impl std::fmt::Debug,
        character: Option<&str>,
    ) -> Self {
        Ctx {
            log: attach.log.clone(),
            also: attach.also.clone(),
            state_dir: attach.state_dir.clone(),
            defines: world.held_defines(),
            zone: format!("{zone:?}"),
            character: character.map(str::to_owned),
            source_key: crate::foldsink::source_key_of(&attach.log, character),
        }
    }
}

/// Where a restored fold continues from; the default is byte zero, a cold fold.
#[derive(Debug, Clone, Default)]
pub struct Resume {
    /// Per log, the character's own first.
    pub offsets: Vec<u64>,
    pub seq: i64,
}

#[derive(Debug, Serialize, Deserialize, PartialEq, Eq)]
struct Key {
    engine: String,
    inputs: String,
}

#[derive(Debug, Serialize, Deserialize)]
struct Header {
    format: u32,
    key: Key,
    offset: u64,
    prefix: String,
    /// The other logs' marks and prefixes, in the key's order.
    also: Vec<(u64, String)>,
    events: u64,
    last_ts: i64,
    epoch_fired: bool,
    session: (i64, i64),
    parts: Vec<(String, usize)>,
    combat: Option<usize>,
}

fn hex(h: u64) -> String {
    format!("{h:016x}")
}

fn engine_identity() -> String {
    let mut h = std::hash::DefaultHasher::new();
    env!("CARGO_PKG_VERSION").hash(&mut h);
    protocol::generated::PROTOCOL_VERSION.hash(&mut h);
    FORMAT.hash(&mut h);
    if let Ok(exe) = std::env::current_exe() {
        if let Ok(meta) = fs::metadata(&exe) {
            meta.len().hash(&mut h);
            if let Ok(m) = meta.modified() {
                m.hash(&mut h);
            }
        }
    }
    hex(h.finish())
}

fn file_stamp(path: &Path, h: &mut std::hash::DefaultHasher) {
    match fs::metadata(path) {
        Ok(meta) => {
            meta.len().hash(h);
            if let Ok(m) = meta.modified() {
                m.hash(h);
            }
        }
        Err(_) => "absent".hash(h),
    }
}

fn inputs_identity(ctx: &Ctx) -> String {
    let mut h = std::hash::DefaultHasher::new();
    let mut defines: Vec<&(String, serde_json::Value)> = ctx.defines.iter().collect();
    defines.sort_by(|a, b| a.0.cmp(&b.0));
    for (family, payload) in defines {
        family.hash(&mut h);
        payload.to_string().hash(&mut h);
    }
    if let Some(dir) = &ctx.state_dir {
        seeds_identity(dir, &ctx.source_key, &mut h);
    }
    if let Some(root) = ctx.log.parent().and_then(Path::parent) {
        file_stamp(&root.join("spells_us.txt"), &mut h);
    }
    ctx.also.hash(&mut h);
    ctx.zone.hash(&mut h);
    ctx.character.hash(&mut h);
    hex(h.finish())
}

/// THE PERSISTED SEEDS, AS THE FOLD READS THEM (perf plan 2026-12-03, E6).
///
/// The key used to hash both files' raw bytes, and the engine itself rewrites both every 60 s while
/// live - so after any play session the next launch missed its checkpoint and scanned the whole log
/// cold. But the fold does not read the files' bytes. `StateDir::read` parses them and
/// `Registry::seed_persisted` seeds every bucket and then DISCARDS this character's own
/// (`begin_source`: the log about to be folded restates it in full). So what decides the fold is:
///
///   * every OTHER character's bucket, in full - nothing re-derives those;
///   * the ORDER of the buckets, this character's included: `begin_source` re-inserts its key in
///     place, so its position is kept even though its content is not;
///   * and nothing else: not this character's counts, not the formatting, not `updatedAt`.
///
/// So that is exactly what is hashed: each bucket's key in file order, and its content unless it is
/// this character's. The files are read with the very readers the seed uses (the shipped baseline
/// and unreadable buckets already dropped), and each bucket is re-serialized from its typed form,
/// whose field and histogram order are fixed. A session that only taught this character more
/// leaves the key where it was; anything that would seed a different fold moves it.
fn seeds_identity(dir: &Path, own_key: &str, h: &mut std::hash::DefaultHasher) {
    let text = |name: &str| fs::read_to_string(dir.join(name)).unwrap_or_default();
    let ledger =
        fold::modules::resist::ledger_file::read_ledger(&text(crate::state::RESIST_LEDGER));
    "resist".hash(h);
    buckets_identity(
        ledger.sources.iter().map(|s| (s.key.as_str(), s)),
        own_key,
        h,
    );
    "overlay".hash(h);
    let overlay = fold::overlay_file::read_register(&text(crate::state::MESSAGE_OVERLAY));
    buckets_identity(overlay.iter().map(|s| (s.key.as_str(), s)), own_key, h);
}

/// One file's buckets in order: each key, and each bucket's content unless it is this character's.
/// A file with no bucket of this character's hashes as if it had one, empty, LAST - which is where
/// `begin_source` puts the key it inserts. The two writers differ on where they file it:
///   * the message overlay is written in register order, so the first session's write puts this
///     character's bucket last, exactly where the seed had it, and that launch still warm-starts;
///   * the resist ledger is written in KEY order (`ResistLedgerStore::source_keys`), so its first
///     write puts this character's bucket at its sorted place. Unless that is last, the key moves
///     once - one cold fold, the conservative direction - and every later session leaves it put.
///
/// Ordering is kept in the key at all because a re-seeded key keeps its position in both stores.
fn buckets_identity<'a, B: Serialize + 'a>(
    buckets: impl Iterator<Item = (&'a str, &'a B)>,
    own_key: &str,
    h: &mut impl Hasher,
) {
    let mut own_seen = false;
    for (key, bucket) in buckets {
        key.hash(h);
        if key == own_key {
            own_seen = true;
        } else {
            serde_json::to_string(bucket).unwrap_or_default().hash(h);
        }
    }
    if !own_seen {
        own_key.hash(h);
    }
}

/// The hash of the log's first `offset` bytes - the log's identity as of the checkpoint.
fn prefix_hash(log: &Path, offset: u64) -> io::Result<String> {
    let mut file = File::open(log)?;
    let mut h = std::hash::DefaultHasher::new();
    let mut buf = vec![0u8; HASH_CHUNK];
    let mut left = offset;
    while left > 0 {
        let want = usize::try_from(left.min(HASH_CHUNK as u64)).unwrap_or(HASH_CHUNK);
        let got = file.read(&mut buf[..want])?;
        if got == 0 {
            return Err(io::Error::other(
                "the log is shorter than the checkpoint's offset",
            ));
        }
        buf[..got].hash(&mut h);
        left -= got as u64;
    }
    Ok(hex(h.finish()))
}

fn path_for(ctx: &Ctx) -> Option<PathBuf> {
    let dir = ctx.state_dir.as_ref()?;
    let name = ctx.log.file_name()?.to_string_lossy();
    Some(dir.join(DIR).join(format!("{name}.zck")))
}

fn say(what: &str) {
    eprintln!("{DIAGNOSTIC_PREFIX} checkpoint: {what}");
}

/// Put a matching checkpoint onto the sink and say where the scan continues from; `Resume`'s
/// default (byte zero) when there is none, it does not match, or it cannot be read.
pub fn try_restore(sink: &mut dyn EventSink, ctx: &Ctx) -> Resume {
    let Some(path) = path_for(ctx) else {
        return Resume::default();
    };
    match read_and_restore(sink, ctx, &path) {
        Ok(resume) => {
            say(&format!(
                "restored from {} at byte {} ({} events); the scan continues from there",
                path.display(),
                resume.offsets.iter().sum::<u64>(),
                resume.seq
            ));
            resume
        }
        Err(e) if e.kind() == io::ErrorKind::NotFound => Resume::default(),
        Err(e) => {
            say(&format!("{} not used ({e}); a cold fold", path.display()));
            Resume::default()
        }
    }
}

fn read_and_restore(sink: &mut dyn EventSink, ctx: &Ctx, path: &Path) -> io::Result<Resume> {
    let mut reader = BufReader::new(File::open(path)?);
    let mut line = String::new();
    reader.read_line(&mut line)?;
    let header: Header = serde_json::from_str(line.trim_end())
        .map_err(|e| io::Error::other(format!("unreadable header: {e}")))?;
    if header.format != FORMAT {
        return Err(io::Error::other(format!(
            "format {} where this build reads {FORMAT}",
            header.format
        )));
    }
    let key = Key {
        engine: engine_identity(),
        inputs: inputs_identity(ctx),
    };
    if header.key != key {
        return Err(io::Error::other(
            "the engine build or the fold's inputs changed",
        ));
    }
    let mut same = prefix_hash(&ctx.log, header.offset)? == header.prefix;
    let mut offsets = vec![header.offset];
    for (log, (offset, prefix)) in ctx.also.iter().zip(&header.also) {
        same = same && prefix_hash(log, *offset)? == *prefix;
        offsets.push(*offset);
    }
    if !same {
        return Err(io::Error::other(
            "the log's bytes before the checkpoint changed",
        ));
    }
    let mut modules = Vec::with_capacity(header.parts.len());
    for (id, len) in &header.parts {
        let mut bytes = vec![0u8; *len];
        reader.read_exact(&mut bytes)?;
        modules.push(ModulePart {
            id: id.clone(),
            bytes,
        });
    }
    let combat = match header.combat {
        Some(len) => {
            let mut bytes = vec![0u8; len];
            reader.read_exact(&mut bytes)?;
            Some(bytes)
        }
        None => None,
    };
    let ck = FoldCheckpoint {
        format: header.format,
        modules,
        combat,
        epoch_fired: header.epoch_fired,
        session: header.session,
        events: header.events,
        last_ts: header.last_ts,
    };
    sink.restore(&ck).map_err(io::Error::other)?;
    Ok(Resume {
        offsets,
        seq: i64::try_from(header.events).unwrap_or(i64::MAX),
    })
}

/// Write the fold at `offsets` - the landing's mark in each log - unless a recent enough checkpoint stands.
/// Failures are said and swallowed: a checkpoint is a convenience, never the truth.
pub fn save(sink: &dyn EventSink, ctx: &Ctx, offsets: &[u64], resumed: &Resume) {
    let offset: u64 = offsets.iter().sum();
    let resumed_from: u64 = resumed.offsets.iter().sum();
    let Some(path) = path_for(ctx) else {
        return;
    };
    if offset < resumed_from.saturating_add(REWRITE_AFTER_BYTES) && resumed_from > 0 {
        return;
    }
    let started = std::time::Instant::now();
    let Some(ck) = sink.checkpoint() else {
        say("not taken: the fold cannot checkpoint at this landing");
        return;
    };
    match write(ctx, &path, offsets, &ck) {
        Ok(bytes) => say(&format!(
            "written to {} ({} MB, {} ms) at byte {offset}",
            path.display(),
            bytes >> 20,
            started.elapsed().as_millis()
        )),
        Err(e) => say(&format!("{} could not be written ({e})", path.display())),
    }
}

fn write(ctx: &Ctx, path: &Path, offsets: &[u64], ck: &FoldCheckpoint) -> io::Result<u64> {
    let Some((&offset, rest)) = offsets.split_first() else {
        return Err(io::Error::other("a fold of no log"));
    };
    let also = ctx
        .also
        .iter()
        .zip(rest)
        .map(|(log, at)| Ok((*at, prefix_hash(log, *at)?)))
        .collect::<io::Result<Vec<_>>>()?;
    let header = Header {
        format: ck.format,
        key: Key {
            engine: engine_identity(),
            inputs: inputs_identity(ctx),
        },
        offset,
        prefix: prefix_hash(&ctx.log, offset)?,
        also,
        events: ck.events,
        last_ts: ck.last_ts,
        epoch_fired: ck.epoch_fired,
        session: ck.session,
        parts: ck
            .modules
            .iter()
            .map(|p| (p.id.clone(), p.bytes.len()))
            .collect(),
        combat: ck.combat.as_ref().map(Vec::len),
    };
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)?;
    }
    let tmp = path.with_extension("zck.tmp");
    let written = (|| -> io::Result<u64> {
        let mut file = File::create(&tmp)?;
        let mut total = 0u64;
        let head = serde_json::to_string(&header).map_err(io::Error::other)?;
        file.write_all(head.as_bytes())?;
        file.write_all(b"\n")?;
        total += head.len() as u64 + 1;
        for p in &ck.modules {
            file.write_all(&p.bytes)?;
            total += p.bytes.len() as u64;
        }
        if let Some(c) = &ck.combat {
            file.write_all(c)?;
            total += c.len() as u64;
        }
        file.sync_all()?;
        Ok(total)
    })();
    match written {
        Ok(total) => {
            fs::rename(&tmp, path)?;
            Ok(total)
        }
        Err(e) => {
            let _ = fs::remove_file(&tmp);
            Err(e)
        }
    }
}
