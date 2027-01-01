//! TWO LOGS READ AS ONE CHARACTER, END TO END (`zengine/src/sources.rs`).
//!
//! The oracle is the ordinary fold: one real log is split into a character's and an alias's, taking
//! turns, with the character's name rewritten in the alias's half. Attached together they must answer
//! exactly what the unsplit log answers - cold, from a checkpoint, and on the live tail.

mod harness;

use std::io::Write;
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

use harness::{attach_params, health, module_snapshot, Client, Engine};
use protocol::generated::{EngineMessage, HealthResultStatus, ReplyResult, SessionAttachParams};
use serde_json::{json, Value};

const FIXTURE: &str = "cw2-loadout-swap-aug2.log";
const PATIENCE: Duration = Duration::from_secs(120);
/// Published state that is a function of the log alone. `character` is absent: it names its file.
const STEADY_MODULES: [&str; 6] = [
    "loot",
    "kills",
    "leveling",
    "roster",
    "itemTiers",
    "classUnlocks",
];

struct Scratch(PathBuf);

impl Scratch {
    fn new(tag: &str) -> Self {
        let dir =
            std::env::temp_dir().join(format!("zengine-combined-{}-{tag}", std::process::id()));
        let _ignored = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).expect("a scratch dir");
        Self(dir)
    }

    fn write(&self, name: &str, text: &str) -> PathBuf {
        let path = self.0.join(name);
        std::fs::write(&path, text).expect("the scratch log");
        path
    }
}

impl Drop for Scratch {
    fn drop(&mut self) {
        let _ignored = std::fs::remove_dir_all(&self.0);
    }
}

fn fixture() -> Vec<String> {
    let path = Path::new(env!("CARGO_MANIFEST_DIR"))
        .ancestors()
        .nth(3)
        .expect("the crate is three levels below the repo root")
        .join("tests")
        .join("fixtures")
        .join(FIXTURE);
    let bytes = std::fs::read(&path).expect("the fixture is readable");
    String::from_utf8_lossy(&bytes)
        .lines()
        .filter(|l| l.starts_with('['))
        .map(str::to_owned)
        .collect()
}

/// The lines as a character's log and an alias's, switching between them every minute of log. A
/// minute is never split, so no two lines of one second land in different files.
fn split(lines: &[String]) -> (String, String) {
    let (mut own, mut alias) = (String::new(), String::new());
    let (mut minute, mut turn) = ("", 0);
    for line in lines {
        if &line[..17] != minute {
            minute = &line[..17];
            turn += 1;
        }
        if turn % 2 == 0 {
            alias.push_str(&line.replace("Primitive", "Zzalias"));
            alias.push_str("\r\n");
        } else {
            own.push_str(line);
            own.push_str("\r\n");
        }
    }
    (own, alias)
}

fn attach(engine: &Engine, log: &Path, also: &[&Path], state: Option<&Path>) -> Client {
    let text = |p: &Path| p.to_string_lossy().into_owned();
    let mut client = engine.connected();
    client.send(&attach_params(
        1,
        SessionAttachParams {
            log_path: text(log),
            also_log_paths: also.iter().map(|p| text(p)).collect(),
            state_dir: state.map(text),
            clock: None,
        },
    ));
    client
}

fn reply(client: &mut Client, id: i64) -> ReplyResult {
    loop {
        match client.recv() {
            EngineMessage::Reply(reply) if *reply.id == id => return reply.result,
            EngineMessage::ErrorReply(e) => panic!("refused: {e:?}"),
            _ => {}
        }
    }
}

/// The steady modules and the event count, once the fold is live and has folded `at_least` events.
fn answers(client: &mut Client, id: &mut i64, at_least: i64) -> Value {
    let deadline = Instant::now() + PATIENCE;
    let events = loop {
        *id += 1;
        client.send(&health(*id));
        let ReplyResult::HealthResult(h) = reply(client, *id) else {
            panic!("session.health answers with a HealthResult");
        };
        let events = h.events.unwrap_or(0);
        if matches!(h.status, HealthResultStatus::Live) && events >= at_least {
            break events;
        }
        assert!(Instant::now() < deadline, "never live at {at_least} events");
        std::thread::sleep(Duration::from_millis(20));
    };
    let mut modules = serde_json::Map::new();
    for m in STEADY_MODULES {
        *id += 1;
        client.send(&module_snapshot(*id, m));
        let ReplyResult::ModuleSnapshotResult(r) = reply(client, *id) else {
            panic!("module.snapshot answers with a ModuleSnapshotResult");
        };
        modules.insert(m.to_owned(), json!({ "seq": r.seq, "state": r.state }));
    }
    json!({ "events": events, "modules": modules })
}

fn whole(scratch: &Scratch, lines: &[String]) -> Value {
    std::fs::create_dir_all(scratch.0.join("whole")).expect("a dir");
    let log = scratch.write(
        "whole/eqlog_Primitive_freeport.txt",
        &(lines.join("\r\n") + "\r\n"),
    );
    let engine = Engine::start();
    let mut client = attach(&engine, &log, &[], None);
    answers(&mut client, &mut 100, 0)
}

#[test]
fn two_logs_answer_what_one_would_and_again_from_the_checkpoint() {
    let scratch = Scratch::new("same");
    let lines = fixture();
    let (own, alias) = split(&lines);
    assert!(
        own.len() > 1000 && alias.len() > 1000,
        "both halves are real"
    );
    let want = whole(&scratch, &lines);
    let own = scratch.write("eqlog_Primitive_freeport.txt", &own);
    let alias = scratch.write("eqlog_Zzalias_freeport.txt", &alias);
    let state = scratch.0.join("profile");
    std::fs::create_dir_all(&state).expect("a state dir");

    let mut first = Engine::watched();
    let mut client = attach(&first, &own, &[&alias], Some(&state));
    assert_eq!(answers(&mut client, &mut 100, 0), want);
    drop(client);
    first.close_stdin_and_wait();

    let second = Engine::watched();
    let mut client = attach(&second, &own, &[&alias], Some(&state));
    assert_eq!(answers(&mut client, &mut 100, 0), want);
    let said = |needle: &str| second.diagnostics().iter().any(|l| l.contains(needle));
    assert!(said("checkpoint: restored"), "{:?}", second.diagnostics());

    // Switching the alias off is a different fold: the combined checkpoint must not answer for it.
    let third = Engine::watched();
    let mut client = attach(&third, &own, &[], Some(&state));
    let alone = answers(&mut client, &mut 100, 0);
    assert!(alone["events"].as_i64() < want["events"].as_i64());
    assert!(!third
        .diagnostics()
        .iter()
        .any(|l| l.contains("checkpoint: restored")));
}

#[test]
fn what_either_character_does_next_is_read_live() {
    let scratch = Scratch::new("live");
    let lines = fixture();
    let cut = lines.len() * 4 / 5;
    let want = whole(&scratch, &lines);
    let (own, alias) = split(&lines[..cut]);
    let own = scratch.write("eqlog_Primitive_freeport.txt", &own);
    let alias = scratch.write("eqlog_Zzalias_freeport.txt", &alias);
    let missing = scratch.0.join("eqlog_Nobody_freeport.txt");

    let engine = Engine::start();
    let mut client = attach(&engine, &own, &[&alias, &missing, &own], None);
    let mut id = 100;
    let head = answers(&mut client, &mut id, 0)["events"]
        .as_i64()
        .unwrap_or(0);

    // The player logs in on the alias and plays out the rest of the log there.
    let rest = lines[cut..].join("\r\n").replace("Primitive", "Zzalias") + "\r\n";
    std::fs::OpenOptions::new()
        .append(true)
        .open(&alias)
        .and_then(|mut f| f.write_all(rest.as_bytes()))
        .expect("append");
    let total = want["events"].as_i64().unwrap_or(0);
    assert!(head < total);
    let got = answers(&mut client, &mut id, total);
    assert_eq!(got["events"], want["events"]);
    assert_eq!(got["modules"]["kills"], want["modules"]["kills"]);
    assert_eq!(
        got["modules"]["loot"]["state"],
        want["modules"]["loot"]["state"]
    );
}
