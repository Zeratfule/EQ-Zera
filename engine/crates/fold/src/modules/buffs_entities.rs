//! The buffs model's ENTITY state — a tiny parallel to the combat world model, sharing its rules.
//!
//! Entities, not names; disposition, not identity. A buff binds to the entity a landing message
//! named, and retiring that entity censors every instance bound to its key. A "pet" is simply the
//! entity currently claimed: there are no pet-specific branches in the instance store, and the only
//! pet-shaped knowledge is the slots below.

use crate::combat::pet_voices::PetVoices;
use crate::jsmap::JsMap;
use crate::modules::buffs_shapes::{Disposition, SELF_KEY};
use eqlog::names::id_key;
use serde::{Deserialize, Serialize};

#[derive(Default, Serialize, Deserialize)]
pub struct PetEntities {
    pub charmed_key: Option<String>,
    pub charmed_display: Option<String>,
    /// A charm that just BROKE but whose entity is not yet retired. Charm and uncharm change an
    /// entity's disposition, never its identity: the mob keeps its buffs and is merely
    /// hostile-capable until you re-charm it. Remembering it here is what lets a re-charm of the
    /// same name — with no intervening death or zone of it — reconnect to the same entity.
    pub broken_charm_key: Option<String>,
    pub broken_charm_display: Option<String>,
    /// The newest summoned pet, which is what the possessive `pet` form means.
    pub summoned_key: Option<String>,
    pub summoned_display: Option<String>,
    /// The other summoned pets alive beside it, oldest first (key, display).
    pub summoned_kin: Vec<(String, String)>,
    /// Which of them still answer an order.
    voices: PetVoices,
    /// The pet's CURRENT hostile fight target (canonical key + display), if cheaply known.
    pub pet_target_key: Option<String>,
    pub pet_target_display: Option<String>,
    /// Display casing for arbitrary bound entities (mobs/players named by a buff message), so the
    /// row's chip reads "Cazic-Thule" and not the lowercased key.
    pub named_entity_display: JsMap<String>,
}

impl PetEntities {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn reset(&mut self) {
        self.clear_for_gap();
        self.named_entity_display.clear();
    }

    /// Session-gap / rebirth clear: every live pet binding goes, learned display casing stays.
    pub fn clear_for_gap(&mut self) {
        self.charmed_key = None;
        self.charmed_display = None;
        self.broken_charm_key = None;
        self.broken_charm_display = None;
        self.summoned_key = None;
        self.summoned_display = None;
        self.summoned_kin.clear();
        self.voices.clear();
        self.pet_target_key = None;
        self.pet_target_display = None;
    }

    /// Current pet identities, for the fade classifier. During a charm-break window the ex-pet is
    /// still the SAME entity, so a buff fading on it is the pet's buff, not a hostile debuff.
    fn charmed_or_broken(&self) -> Option<&str> {
        self.charmed_key
            .as_deref()
            .or(self.broken_charm_key.as_deref())
    }

    /// The current pet's canonical entity key (summoned preferred, else charmed).
    fn current_pet_key(&self) -> Option<&str> {
        self.summoned_key.as_deref().or(self.charmed_key.as_deref())
    }

    /// The current pet's display name (summoned preferred, else charmed).
    fn current_pet_display(&self) -> Option<&str> {
        self.summoned_display
            .as_deref()
            .or(self.charmed_display.as_deref())
    }

    /// Is this key one of the summoned pets?
    pub fn is_summoned(&self, key: &str) -> bool {
        self.summoned_key.as_deref() == Some(key) || self.summoned_kin.iter().any(|(k, _)| k == key)
    }

    /// The display name of a summoned pet, or `None` when the key is not one.
    pub fn summoned_name(&self, key: &str) -> Option<String> {
        if self.summoned_key.as_deref() == Some(key) {
            return self.summoned_display.clone();
        }
        let kin = self.summoned_kin.iter().find(|(k, _)| k == key);
        kin.map(|(_, display)| display.clone())
    }

    /// A summoned pet claimed you. Returns the pets the roll call says are gone.
    pub fn claim_summoned(&mut self, key: &str, name: &str, ts: i64, spoke: bool) -> Vec<String> {
        if !self.is_summoned(key) {
            let prior = self.summoned_key.replace(key.to_string());
            let shown = self.summoned_display.replace(name.to_string());
            self.summoned_kin.extend(prior.zip(shown));
        }
        self.voices.claim(key, ts, spoke)
    }

    /// Disposition for a named message target: a live pet, else hostile.
    pub fn disp_for_named_target(&self, target: &str) -> Disposition {
        let k = id_key(target);
        if self.charmed_key.as_deref() == Some(k.as_str()) {
            return Disposition::Charmed;
        }
        if self.is_summoned(&k) {
            return Disposition::Summoned;
        }
        Disposition::Hostile
    }

    /// A fade-target NAME against the current pet identities. A targetless fade is yours; the
    /// literal `pet` form prefers the SUMMONED pet (the class pet is EQ's canonical "pet") and falls
    /// back to the charmed one; with no known pet it is still a pet-form fade and reads summoned.
    fn classify_fade_target(&self, target_name_key: Option<&str>) -> Disposition {
        let Some(key) = target_name_key else {
            return Disposition::Zelf;
        };
        if key == "pet" {
            if self.summoned_key.is_some() {
                return Disposition::Summoned;
            }
            if self.charmed_or_broken().is_some() {
                return Disposition::Charmed;
            }
            return Disposition::Summoned;
        }
        if self.is_summoned(key) {
            return Disposition::Summoned;
        }
        if self.charmed_or_broken() == Some(key) {
            return Disposition::Charmed;
        }
        Disposition::Hostile
    }

    /// Resolve a `buffFade`'s raw target into an entity key + disposition.
    pub fn fade_target_entity(&self, raw_target: Option<&str>) -> (String, Disposition) {
        // An EMPTY target is a targetless fade, not a named one.
        let Some(raw) = raw_target.filter(|t| !t.is_empty()) else {
            return (SELF_KEY.to_string(), Disposition::Zelf);
        };
        if raw == "pet" {
            // Possessive `Your pet's …` — resolve against the CURRENT pet entity.
            let disp = self.classify_fade_target(Some("pet"));
            let key = self.current_pet_key().unwrap_or("pet").to_string();
            return (key, disp);
        }
        let name_key = id_key(raw);
        let disp = self.classify_fade_target(Some(&name_key));
        (name_key, disp)
    }

    /// The expiry target display for a fade: targetless is self; the possessive `pet` form is the
    /// current pet's display name; a named mob is its raw name, because the fade line keeps casing.
    pub fn buff_fade_target_display(&self, raw_target: Option<&str>, entity_key: &str) -> String {
        let Some(raw) = raw_target.filter(|t| !t.is_empty()) else {
            return SELF_KEY.to_string();
        };
        if raw == "pet" {
            return self
                .named_entity_display
                .get(entity_key)
                .cloned()
                .or_else(|| self.current_pet_display().map(str::to_string))
                .unwrap_or_else(|| "pet".to_string());
        }
        raw.to_string()
    }

    /// Map an entity key to an expiry target: self, or the entity's display name.
    pub fn target_display_for(&self, entity_key: &str) -> String {
        if entity_key == SELF_KEY {
            return SELF_KEY.to_string();
        }
        self.named_entity_display
            .get(entity_key)
            .cloned()
            .unwrap_or_else(|| entity_key.to_string())
    }

    /// Best display name for an entity key (a pet, the inferred target, a named mob, else the key).
    pub fn entity_display_for(&self, entity_key: &str) -> Option<String> {
        if let Some(name) = self.summoned_name(entity_key) {
            return Some(name);
        }
        if self.charmed_key.as_deref() == Some(entity_key) {
            return self.charmed_display.clone();
        }
        if self.pet_target_key.as_deref() == Some(entity_key) {
            return self.pet_target_display.clone();
        }
        if entity_key == "unknown-hostile" || entity_key == "pet" {
            return None;
        }
        Some(
            self.named_entity_display
                .get(entity_key)
                .cloned()
                .unwrap_or_else(|| entity_key.to_string()),
        )
    }

    /// Clear the entity from pet state if it was a pet (charmed / broken-charm / summoned).
    pub fn retire_slots(&mut self, entity_key: &str) {
        if self.charmed_key.as_deref() == Some(entity_key) {
            self.charmed_key = None;
            self.charmed_display = None;
        }
        if self.broken_charm_key.as_deref() == Some(entity_key) {
            self.broken_charm_key = None;
            self.broken_charm_display = None;
        }
        self.voices.remove(entity_key);
        self.summoned_kin.retain(|(k, _)| k != entity_key);
        if self.summoned_key.as_deref() == Some(entity_key) {
            let heir = self.summoned_kin.pop();
            (self.summoned_key, self.summoned_display) = heir.unzip();
        }
    }

    /// Zone: the charmed pet is left behind, and so is a broken-charm entity — its actives were
    /// already censored by the instance store, so dropping it here makes a later charm of that name
    /// a fresh entity. The inferred fight target goes unconditionally.
    pub fn clear_on_zone(&mut self) -> bool {
        let mut changed = false;
        if self.charmed_key.is_some() {
            self.charmed_key = None;
            self.charmed_display = None;
            changed = true;
        }
        if self.broken_charm_key.is_some() {
            self.broken_charm_key = None;
            self.broken_charm_display = None;
            changed = true;
        }
        self.pet_target_key = None;
        self.pet_target_display = None;
        changed
    }
}
