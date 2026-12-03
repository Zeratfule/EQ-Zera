use super::{
    annotate_drop_eras, knowledge_from_catalog, merge_local_knowledge, quests_by_mob, Identity,
};
use fold::knowledge::{NoOwnLoot, OwnLoot, SeenDrop};
use serde_json::{json, Map, Value};

struct Looted(Vec<SeenDrop>);
impl OwnLoot for Looted {
    fn drops_across(&self, _spellings: &[String]) -> Vec<SeenDrop> {
        self.0.clone()
    }
}

fn id(name: &str) -> Identity {
    Identity {
        canonical: name.to_owned(),
        keys: vec![name.to_lowercase()],
        aliased: false,
    }
}

#[test]
fn a_catalog_entry_states_only_what_the_page_states() {
    let entry = json!({
        "page": "A zol ghoul knight", "name": "a zol ghoul knight",
        "level": "36-40", "zones": ["Lower Guk"], "drops": ["Amber"]
    });
    let out = knowledge_from_catalog("A zol ghoul knight", &entry);
    assert_eq!(out["levelText"], "36-40");
    assert_eq!(out["zone"], "Lower Guk");
    assert_eq!(out["dropsWiki"][0], json!({ "item": "Amber" }));
    assert_eq!(
        out["dropsWiki"][0].get("rarity"),
        None,
        "the catalog states no rarity"
    );

    // A merchant page states no loot at all and comes back with no drop list rather than an
    // empty one — reading a vendor's stock as loot would be a claim the page does not make.
    let merchant = json!({ "page": "Key Master", "name": "Key Master" });
    let out = knowledge_from_catalog("Key Master", &merchant);
    assert_eq!(out.get("dropsWiki"), None);
    assert_eq!(out.get("levelText"), None);
}

#[test]
fn your_own_loot_is_attached_as_its_own_list_and_never_as_drops() {
    let base = knowledge_from_catalog(
        "a sand giant",
        &json!({ "page": "A sand giant", "drops": ["Amber"] }),
    );
    let loot = Looted(vec![SeenDrop {
        item: "Giant Toe".into(),
        count: 3,
        last_ts: 7,
    }]);
    let out = merge_local_knowledge(
        base,
        &id("a sand giant"),
        &super::MobQuestIndex::new(),
        &loot,
    );
    assert_eq!(out["dropsWiki"].as_array().expect("wiki drops").len(), 1);
    assert_eq!(
        out["dropsSeen"][0],
        json!({ "item": "Giant Toe", "count": 3, "lastTs": 7 })
    );
}

#[test]
fn a_mob_you_have_never_looted_carries_no_drops_seen_key_at_all() {
    let base =
        json!({ "name": "a sand giant", "cached": true, "dropsSeen": [{ "item": "stale" }] });
    let out = merge_local_knowledge(
        base,
        &id("a sand giant"),
        &super::MobQuestIndex::new(),
        &NoOwnLoot,
    );
    assert_eq!(out.get("dropsSeen"), None, "absent, never an empty claim");
}

#[test]
fn the_quest_cross_ref_is_read_off_related_npcs() {
    let quests = vec![json!({
        "name": "Corrupt Guards", "page": "Corrupt Guards", "giver": "Vhalen", "startZone": "Qeynos",
        "relatedNpcs": ["A Corrupt Qeynos Guard", "a corrupt qeynos guard"]
    })];
    let index = quests_by_mob(&quests);
    let base = json!({ "name": "a corrupt qeynos guard", "cached": true });
    let out = merge_local_knowledge(
        base,
        &Identity {
            canonical: "a corrupt qeynos guard".into(),
            keys: vec!["a corrupt qeynos guard".into()],
            aliased: false,
        },
        &index,
        &NoOwnLoot,
    );
    let uses = out["quests"].as_array().expect("quests");
    assert_eq!(uses.len(), 1, "two spellings of one NPC are one quest use");
    assert_eq!(uses[0]["giver"], "Vhalen");
    assert_eq!(uses[0]["zone"], "Qeynos");
}

#[test]
fn the_era_annotation_attaches_evidence_and_reaches_no_verdict() {
    let mut items = Map::new();
    items.insert(
        "brain of cazic thule".to_owned(),
        json!({ "page": "Brain of Cazic Thule", "eraTag": "FearHateRevamp",
                "dropsFrom": [{ "mob": "Cazic Thule", "zone": "Plane of Fear" }, { "mob": "x", "zone": "Plane of Fear" }] }),
    );
    let record = json!({ "name": "Cazic-Thule", "cached": true,
                         "dropsWiki": [{ "item": "Brain of Cazic Thule" }, { "item": "Amber" }] });
    let out = annotate_drop_eras(record, &crate::items::ItemDb::of(&Value::Object(items)));
    assert_eq!(out["dropsWiki"][0]["eraTag"], "FearHateRevamp");
    assert_eq!(
        out["dropsWiki"][0]["eraZones"],
        json!(["Plane of Fear"]),
        "deduped"
    );
    assert_eq!(
        out["dropsWiki"][1].get("eraTag"),
        None,
        "an item the corpus lacks is unchanged"
    );
    // No verdict of any kind is written.
    assert_eq!(out["dropsWiki"][0].get("outOfEra"), None);
    let _: &Value = &out;
}
