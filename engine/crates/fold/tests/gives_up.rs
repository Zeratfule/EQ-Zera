//! Venril Sathir gives up: he pays no experience and is never slain. In an instance the win is
//! yours, and experience beside it is not his; in the open world his shout credits nobody.

use fold::event::Event;
use fold::{registered, ClusterDeps, Fold};
use serde_json::Value;

fn mobs_after(zone: &str) -> Value {
    let mut f = Fold::new(registered(ClusterDeps::default()), i64::MAX);
    let enter = format!(r#"{{"kind":"zone","seq":0,"ts":0,"raw":"z","zone":"{zone}"}}"#);
    for line in [
        enter.as_str(),
        r#"{"kind":"expGain","seq":1,"ts":59000,"raw":"e","party":true}"#,
        r#"{"kind":"death","seq":2,"ts":60000,"raw":"d","name":"Venril Sathir","bySelf":false,"gaveUp":true}"#,
        r#"{"kind":"death","seq":3,"ts":60000,"raw":"d","name":"a wurm","bySelf":true}"#,
    ] {
        f.on_primary(&Event::from_json(line).expect("a JSON event"), false);
    }
    f.registry.snapshot_of("kills").expect("registered")["state"]["mobs"].clone()
}

#[test]
fn in_your_instance_it_is_your_win() {
    let mobs = mobs_after("Veeshan's Peak - Solo");
    assert_eq!(mobs["venril sathir"]["tiers"]["0"]["credited"], 1);
    assert_eq!(
        mobs["a wurm"]["credited"], 1,
        "the experience was the wurm's"
    );
}

#[test]
fn in_the_open_world_it_is_seen_and_credits_nobody() {
    let mobs = mobs_after("Veeshan's Peak");
    assert_eq!(mobs["venril sathir"]["count"], 1);
    assert_eq!(mobs["venril sathir"]["credited"], 0);
}
