//! THE LOGS ONE ATTACH READS (Discord request, 2027-01-01): the character's own, and any the player
//! switched on to be read with it.
//!
//! An EQ Legends alias writes its own `eqlog_<Alias>_<server>.txt`, so half of one character's loot,
//! quests and AAs sat in a file the fold never opened. The logs are merged LINE BY LINE ON THEIR OWN
//! STAMPS into one history, so every module sees one stream in time order and none of them learns
//! that there was ever more than one file.
//!
//!   * Order within a file is never changed; between files the older head goes first, and a tie goes
//!     to the character's own log. An unstamped line travels with the line above it.
//!   * In a log that is not the character's own, its own character's name is read as this one's
//!     ([`Alias`]): `Alias\`s warder` is your warder, and a heal on `Alias` is a heal on you.
//!   * One log is the ordinary case and takes the ordinary path: no queue, no rename, and the event
//!     sequence it always had.

use std::borrow::Cow;
use std::collections::VecDeque;
use std::fs::File;
use std::io::{self, Read, Seek, SeekFrom};
use std::path::PathBuf;

use eqlog::parse::Parser;
use eqlog::tail::{FileTail, TailCore, TailStart};
use protocol::generated::SessionAttachParams;

use crate::ingest::character_of;

/// What one attach hands its ingest. The three facts travel together from `session.attach` to the
/// parser, and one struct is what stops a call site dropping the one it has no use for.
#[derive(Debug, Clone, Default)]
pub struct Attach {
    /// The log to fold.
    pub log: PathBuf,
    /// Other logs to read into the same history - see [`crate::sources`].
    pub also: Vec<PathBuf>,
    /// The app's `userData`, or `None` for no persistence at all. See [`crate::state`].
    pub state_dir: Option<PathBuf>,
    /// What the host says about its own clock. Empty means the engine resolves alone.
    pub clock: eqlog::ZoneHint,
}

/// The logs a client named: the character's own, and the others to read with it.
pub struct Logs {
    pub log: PathBuf,
    /// Only the ones worth opening: present, named once, and not the character's own. Settled here,
    /// once per attach, so the checkpoint's key and the scan can never disagree about the list.
    pub also: Vec<PathBuf>,
}

impl<S: AsRef<str> + ?Sized> From<&S> for Logs {
    fn from(log: &S) -> Self {
        Logs {
            log: PathBuf::from(log.as_ref()),
            also: Vec::new(),
        }
    }
}

impl Logs {
    #[must_use]
    pub fn of(params: &SessionAttachParams) -> Self {
        let mut logs = Logs::from(&params.log_path);
        for path in params.also_log_paths.iter().map(PathBuf::from) {
            if path != logs.log && !logs.also.contains(&path) && path.is_file() {
                logs.also.push(path);
            }
        }
        logs
    }
}

/// Another log's character, and the name to read it as.
#[derive(Debug, Clone)]
struct Alias {
    from: String,
    to: String,
}

impl Alias {
    /// `line` with every whole-word `from` read as `to`; untouched, and not copied, without one.
    fn read<'a>(&self, line: &'a str) -> Cow<'a, str> {
        let mut out = String::new();
        let mut kept = 0;
        for (at, found) in line.match_indices(self.from.as_str()) {
            let end = at + found.len();
            let inside = |c: Option<char>| c.is_some_and(char::is_alphanumeric);
            if inside(line[..at].chars().next_back()) || inside(line[end..].chars().next()) {
                continue;
            }
            out.push_str(&line[kept..at]);
            out.push_str(&self.to);
            kept = end;
        }
        if kept == 0 {
            return Cow::Borrowed(line);
        }
        out.push_str(&line[kept..]);
        Cow::Owned(out)
    }
}

/// One log under the scan.
struct Source {
    path: PathBuf,
    alias: Option<Alias>,
    file: File,
    core: TailCore,
    /// Lines read and not yet folded, with their stamps. Only the merge fills it.
    pending: VecDeque<(i64, String)>,
    last_ts: i64,
    done: bool,
}

impl Source {
    /// Read until a whole line is waiting or the file ends. Returns the bytes read.
    fn refill(&mut self, parser: &Parser, buf: &mut [u8]) -> io::Result<u64> {
        let mut read = 0;
        while self.pending.is_empty() && !self.done {
            let got = self.file.read(buf)?;
            self.done = got == 0;
            read += got as u64;
            let (pending, last_ts, alias) = (&mut self.pending, &mut self.last_ts, &self.alias);
            self.core.consume(&buf[..got], |line| {
                *last_ts = parser.stamp_of(line).unwrap_or(*last_ts);
                let line = alias.as_ref().map_or(Cow::Borrowed(line), |a| a.read(line));
                pending.push_back((*last_ts, line.into_owned()));
            });
        }
        Ok(read)
    }
}

/// Every log of one attach, each open at the byte its scan starts from. The character's own first.
pub struct Sources {
    list: Vec<Source>,
    size: u64,
}

impl Sources {
    /// `offsets` is where each continues from, in the same order; a missing one is byte zero.
    pub fn open(attach: &Attach, character: Option<&str>, offsets: &[u64]) -> io::Result<Self> {
        let mut list = Vec::new();
        let mut size = 0;
        for (i, path) in std::iter::once(&attach.log).chain(&attach.also).enumerate() {
            let mut file = File::open(path)?;
            size += file.metadata()?.len();
            let offset = offsets.get(i).copied().unwrap_or(0);
            file.seek(SeekFrom::Start(offset))?;
            let alias = character_of(path)
                .zip(character.map(str::to_owned))
                .filter(|(from, to)| i > 0 && from != to)
                .map(|(from, to)| Alias { from, to });
            list.push(Source {
                path: path.clone(),
                alias,
                file,
                core: TailCore::at(offset),
                pending: VecDeque::new(),
                last_ts: 0,
                done: false,
            });
        }
        Ok(Self { list, size })
    }

    /// Every log's size at the open, together: the loading bar's denominator.
    #[must_use]
    pub fn size(&self) -> u64 {
        self.size
    }

    /// Each log's mark, in order: what a checkpoint of this fold has to name.
    #[must_use]
    pub fn marks(&self) -> Vec<u64> {
        self.list
            .iter()
            .map(|s| s.core.checkpoint_offset())
            .collect()
    }

    /// Every log's mark together, as the one coordinate progress is reported in.
    #[must_use]
    pub fn total(&self) -> TailCore {
        TailCore::at(self.marks().iter().sum())
    }

    /// One step of the scan: read about `buf` of log and hand `emit` its complete lines in order.
    /// `Ok(false)` once every log is exhausted.
    pub fn step(
        &mut self,
        parser: &Parser,
        buf: &mut [u8],
        mut emit: impl FnMut(&str),
    ) -> io::Result<bool> {
        if let [only] = self.list.as_mut_slice() {
            let got = only.file.read(buf)?;
            only.core.consume(&buf[..got], emit);
            return Ok(got > 0);
        }
        let mut read = 0;
        while read < buf.len() as u64 {
            for source in &mut self.list {
                read += source.refill(parser, buf)?;
            }
            // `min_by_key` keeps the first of equals, which is the character's own log.
            let oldest = self
                .list
                .iter_mut()
                .filter(|s| !s.pending.is_empty())
                .min_by_key(|s| s.pending[0].0);
            let Some((_, line)) = oldest.and_then(|s| s.pending.pop_front()) else {
                return Ok(false);
            };
            emit(&line);
        }
        Ok(true)
    }

    /// The live tails, each from exactly where its scan stopped.
    #[must_use]
    pub fn into_tails(self) -> Tails {
        Tails(
            self.list
                .into_iter()
                .map(|s| {
                    let at = TailStart::At(s.core.checkpoint_offset());
                    (FileTail::open(s.path, at), s.alias)
                })
                .collect(),
        )
    }
}

/// Every log of one attach, followed live. One character is in the world at a time, so the logs take
/// turns and a poll simply asks each in order.
pub struct Tails(Vec<(FileTail, Option<Alias>)>);

impl Tails {
    /// Poll every log once. A log that fails does not stop the others; the last failure is returned.
    pub fn poll(&mut self, mut emit: impl FnMut(&str)) -> io::Result<()> {
        let mut outcome = Ok(());
        for (tail, alias) in &mut self.0 {
            let polled = tail.poll(|line| match alias {
                Some(a) => emit(&a.read(line)),
                None => emit(line),
            });
            if let Err(e) = polled {
                outcome = Err(e);
            }
        }
        outcome
    }

    #[must_use]
    pub fn read_offset(&self) -> u64 {
        self.0.iter().map(|(t, _)| t.read_offset()).sum()
    }

    #[must_use]
    pub fn checkpoint_offset(&self) -> u64 {
        self.0.iter().map(|(t, _)| t.checkpoint_offset()).sum()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_alias_is_read_as_the_character_and_only_as_a_whole_word() {
        let a = Alias {
            from: "Bob".to_owned(),
            to: "Kremmel".to_owned(),
        };
        assert_eq!(
            a.read("Bob`s warder hits Bob."),
            "Kremmel`s warder hits Kremmel."
        );
        assert_eq!(a.read("Bobby hits a Bobcat"), "Bobby hits a Bobcat");
        assert!(matches!(a.read("You hit a rat"), Cow::Borrowed(_)));
    }
}
