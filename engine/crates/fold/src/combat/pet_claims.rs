//! CREDITING A PET WITH WHAT IT DID BEFORE IT SPOKE.
//!
//! A pet prints nothing about its owner until it is ordered (or asked `/pet who leader`), so its first
//! fights land in a recorded `Other` row under its own name. Deleting that row, as `retract_other`
//! does for a charm (whose earlier damage really was not yours), made a fresh pet's damage vanish at
//! its first order: on a real three-pet log, eight minutes of two pets at once.
//!
//! The row MOVES to the pet instead. The bound is your last order before the claim: the pet was not
//! yours then or it would have answered, so a fight that ended earlier is a namesake's and is left
//! alone. Pet names are random but not unique; the same log has a group-mate's pet and the player's
//! own sharing one, hours apart.

use crate::combat::aggregate::{Agg, DamageEvent, SourceKind, SourceRef};
use crate::combat::encounter::Encounter;
use crate::combat::ingest::bind_pet_claim;
use crate::combat::pet_voices::WARDER;
use crate::combat::routing::Attribution;
use crate::combat::state::EngineState;
use crate::combat::world::DeathResolution;
use crate::event::{Event, Key, Kind};
use eqlog::names::id_key_ref;
use std::sync::Arc;

/// `Kremmel\`s warder` - the one summoned pet whose NAME says whose it is.
fn is_your_warder(st: &EngineState, name: &str) -> bool {
    let key = id_key_ref(name);
    let owner = key.strip_suffix(WARDER);
    owner.is_some() && owner == st.player_key.as_deref()
}

/// Your warder swung, so it is yours from that swing on: there is nothing to ask it.
pub fn claim_warder(st: &mut EngineState, ev: &Event) {
    if !matches!(ev.kind_of(), Kind::Damage | Kind::Miss) {
        return;
    }
    let Some(name) = ev.str(Key::Attacker).filter(|n| n.ends_with(WARDER)) else {
        return;
    };
    if is_your_warder(st, name) && !st.pet_names.contains(id_key_ref(name).as_ref()) {
        bind_pet_claim(st, name, ev.ts(), "name");
    }
}

/// Two or three warders are out at once under ONE name, and the log never says which of them died.
/// So a warder's death retires nobody: the name stays yours, and the survivors keep counting in the
/// same row. If it was the only one, nothing swings under that name until you summon another.
pub fn death(st: &mut EngineState, name: &str, ts: i64, killer: Option<&str>) -> DeathResolution {
    if !is_your_warder(st, name) {
        return st.world.death(name, ts, killer);
    }
    DeathResolution {
        was_pet: true,
        ambiguous: false,
        reason: "your warder; any others share its name".to_string(),
    }
}

/// Your pet landed a hit on something that is not one of your pets, so it is alive whether or not it
/// answers the next order (`pet_voices.rs`).
pub fn note_swing(st: &mut EngineState, at: &Attribution, ev: &DamageEvent<'_>) {
    let Attribution::OutPet { pet_key, .. } = at else {
        return;
    };
    if !st.pet_names.contains(id_key_ref(ev.target).as_ref()) {
        st.world.voices.acted(pet_key, ev.ts);
    }
}

/// The summoned pet `name_key`, now instance `id`, has just proved it is yours: move its recorded row
/// in every fight since your last order. The zone total cannot be split, so with a namesake in this
/// stay it falls back to dropping the row and counting from here.
pub fn credit_earlier_damage(st: &mut EngineState, name_key: &str, label: &str, id: &str, ts: i64) {
    if st.roster.admitted.contains(name_key)
        || !st.others.is_recorded(name_key)
        || !st.others.note_pet(name_key)
    {
        return;
    }
    st.others.forget(name_key);
    let pet = SourceRef {
        id: format!("pet:{id}"),
        name: label.to_string(),
        kind: SourceKind::Pet,
    };
    let row = format!("member:{name_key}");
    let since = st.world.voices.asked_before(ts);
    let namesake = |e: &Encounter| since.is_some_and(|s| e.last_ts < s);
    let zone_start = st.zone_start_ts;
    let holds = |e: &Encounter| e.agg.out.contains_key(&row);
    let mixed = st
        .history
        .iter()
        .any(|e| namesake(e) && e.start_ts >= zone_start && holds(e));
    if mixed {
        st.zone_agg.drop_out(&row);
    } else {
        move_row(&mut st.zone_agg, &row, &pet);
    }
    if let Some(enc) = st.current.as_mut().filter(|e| holds(e)) {
        move_row(&mut enc.agg, &row, &pet);
        enc.summary = None;
    }
    // A finished fight is shared with the lane's rollback base, so it is copied only when it changes.
    for slot in st.history.iter_mut().filter(|e| holds(e) && !namesake(e)) {
        let enc = Arc::make_mut(slot);
        move_row(&mut enc.agg, &row, &pet);
        enc.summary = None;
    }
    let text = format!("⚡ {label}: its earlier damage is now credited to you");
    st.log(ts, "pet", "info", text);
}

/// Succession: a claim can retire a pet that stopped answering (`pet_voices.rs`) inside the world
/// model, and the name index has to follow it out or routing would go on admitting the retired
/// pet's swings as yours. The world model decides; the index and the charm model are told.
pub fn retire_unanswering(st: &mut EngineState, ts: i64) {
    for gone in st.sync_pet_names() {
        st.charm.release(&gone);
        st.log(
            ts,
            "pet",
            "info",
            format!("✕ {gone} retired - it no longer answers orders"),
        );
    }
}

/// If the pet already has a row here the recorded one is only dropped: two histories cannot be
/// spliced.
fn move_row(agg: &mut Agg, row: &str, pet: &SourceRef) {
    let Some(mut stat) = agg.out.get(row).cloned() else {
        return;
    };
    agg.out.remove(row);
    if !agg.out.contains_key(&pet.id) {
        stat.name.clone_from(&pet.name);
        stat.kind = pet.kind;
        agg.out.insert(pet.id.clone(), stat);
    }
}
