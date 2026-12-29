//! WHICH SUMMONED PETS ARE STILL ALIVE, judged by who answers an order.
//!
//! Until the 2026-12-15 client you had one class pet, and re-summoning despawned it with no line at
//! all, so the successor's claim was the only evidence and it retired the predecessor on the spot. A
//! three-class character can now keep THREE. Measured on a real log: from 2026-12-16 every order is
//! answered by three `told you, 'Attacking … Master.'` lines in one second, the same three names for
//! hours, and never more than one name before it. Under the old rule the last to speak held the slot
//! and the other two lost it on every order (Discord report, KnineDHP: "either dont show at all or
//! list as another DPS source").
//!
//! So a newcomer no longer condemns anybody. It puts the others ON NOTICE, and a pet on notice that
//! stays silent through the next whole order is gone. The verdict falls when the order AFTER that
//! one begins, because the answers to an order arrive one line at a time and none of them is last
//! until time has passed. A despawned pet lingers for an order or two in the meantime, which costs
//! nothing: it swings at nobody. Which is also the one defence: a pet that has answered before and has
//! SWUNG since the order was never asked (the pet window can order one of three), so it stays.
//!
//! Used by the combat world model and the buffs model, so the two cannot disagree about who is alive.

use crate::combat::state::EngineState;
use eqlog::names::id_key;
use serde::{Deserialize, Serialize};

/// One class, one pet, three classes. The bound for pets nobody ever orders.
pub const MAX_PETS: usize = 3;
/// Answers to one order share a second in the log; two covers one that straddles the tick.
const ORDER_MS: i64 = 2_000;

/// A beastlord pet is `<You>\`s warder`. Two or three share that one name, so its silence says nothing.
pub const WARDER: &str = "`s warder";

#[derive(Debug, Clone, Serialize, Deserialize)]
struct Voice {
    key: String,
    joined: i64,
    /// The last time it answered an order; `None` for a pet bound some other way.
    spoke: Option<i64>,
    /// The last time it swung at something. Only the combat model sees swings.
    #[serde(default)]
    acted: Option<i64>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct PetVoices {
    pets: Vec<Voice>,
    /// When the order being answered began.
    order: Option<i64>,
    /// When the order before that one began.
    #[serde(default)]
    prior_order: Option<i64>,
    /// When a newcomer last put the others on notice; cleared by the verdict.
    notice: Option<i64>,
}

impl PetVoices {
    /// `key` is your summoned pet, and `spoke` says it answered an order (the owner-only tell) rather
    /// than being bound by a leader answer or a pet-only buff. Returns the pets now known gone.
    pub fn claim(&mut self, key: &str, ts: i64, spoke: bool) -> Vec<String> {
        let mut gone = Vec::new();
        if spoke && self.order.is_none_or(|o| ts > o + ORDER_MS) {
            gone = self.verdict();
            self.prior_order = self.order.replace(ts);
        }
        if key.ends_with(WARDER) {
            return gone; // its name already says whose it is: never on trial, and condemns nobody
        }
        match self.pets.iter_mut().find(|p| p.key == key) {
            Some(p) if spoke => p.spoke = Some(ts),
            Some(_) => {}
            None => {
                if !self.pets.is_empty() {
                    self.notice = Some(ts);
                }
                self.pets.push(Voice {
                    key: key.to_string(),
                    joined: ts,
                    spoke: spoke.then_some(ts),
                    acted: None,
                });
            }
        }
        if !spoke && self.pets.len() > MAX_PETS {
            // Longest unheard. Not while an order is being answered: when all three are replaced (you
            // died), the old names and the new share one moment, and a pet that is about to answer
            // must not be dropped to make room. The verdict clears those.
            let at = (0..self.pets.len()).min_by_key(|&i| {
                let p = &self.pets[i];
                p.spoke.unwrap_or(p.joined)
            });
            gone.extend(at.map(|i| self.pets.remove(i).key));
        }
        gone
    }

    /// The order just finished, read against the notice: whoever was there before it and said nothing.
    fn verdict(&mut self) -> Vec<String> {
        let (Some(order), Some(notice)) = (self.order, self.notice) else {
            return Vec::new();
        };
        if order + ORDER_MS < notice {
            return Vec::new(); // the newcomer arrived after that order: nobody has been asked yet
        }
        let silent = |p: &Voice| p.joined < order && p.spoke.is_none_or(|t| t < order);
        // Never for a pet that has not once answered: that may be a mob bound by mistake.
        let busy = |p: &Voice| p.spoke.is_some() && p.acted.is_some_and(|t| t > order);
        // Whoever is spared for swinging stays on notice for the next order.
        let spared = self.pets.iter().any(|p| silent(p) && busy(p));
        self.notice = spared.then_some(order);
        let gone = self
            .pets
            .iter()
            .filter(|p| silent(p) && !busy(p))
            .map(|p| p.key.clone());
        let gone: Vec<String> = gone.collect();
        self.pets.retain(|p| !gone.contains(&p.key));
        gone
    }

    /// `key` swung at something that is not one of your pets.
    pub fn acted(&mut self, key: &str, ts: i64) {
        if let Some(p) = self.pets.iter_mut().find(|p| p.key == key) {
            p.acted = Some(ts);
        }
    }

    /// The last order given before the claim at `ts`: a pet first heard from now was not yours then,
    /// or it would have answered. `None` when you have never given one.
    pub fn asked_before(&self, ts: i64) -> Option<i64> {
        let current = self.order.is_some_and(|o| ts <= o + ORDER_MS);
        if current {
            self.prior_order
        } else {
            self.order
        }
    }

    /// It died, or was left behind.
    pub fn remove(&mut self, key: &str) {
        self.pets.retain(|p| p.key != key);
    }

    pub fn clear(&mut self) {
        *self = PetVoices::default();
    }
}

/// Can the target of your pet-only buff's landing message be your pet at all?
///
/// Not YOU: that is a self-buff the DB mislabels, and the third-person form can still name you when
/// another player's buff lands on you in the same second. The `unwrap_or_default` is load-bearing:
/// with no player key known yet the comparison is against the empty string, which a whitespace-only
/// target's key also is.
///
/// Nor anything you have HIT. A mob healing itself in the same second prints the same sentence your
/// pet heal does, and your pet is never what you are fighting.
pub fn could_be_your_pet(st: &EngineState, target: &str) -> bool {
    let key = id_key(target);
    key != st.player_key.as_deref().unwrap_or_default() && !st.ever_struck.contains(&key)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn order(v: &mut PetVoices, ts: i64, names: &[&str]) -> Vec<String> {
        names.iter().flat_map(|n| v.claim(n, ts, true)).collect()
    }

    #[test]
    fn three_pets_answering_every_order_all_stay() {
        let mut v = PetVoices::default();
        for ts in [0, 60_000, 60_500, 3_600_000, 3_605_000] {
            assert!(order(&mut v, ts, &["jeber", "genektik", "warder"]).is_empty());
        }
        assert_eq!(v.pets.len(), 3);
    }

    #[test]
    fn a_replaced_pet_goes_once_it_misses_an_order() {
        let mut v = PetVoices::default();
        order(&mut v, 0, &["jaber"]);
        // The successor's first answer condemns nobody; the next order delivers the verdict.
        assert!(order(&mut v, 60_000, &["gonekn"]).is_empty());
        assert_eq!(order(&mut v, 90_000, &["gonekn"]), ["jaber"]);
        assert!(order(&mut v, 120_000, &["gonekn"]).is_empty());
    }

    #[test]
    fn one_of_three_replaced_takes_only_that_one() {
        let mut v = PetVoices::default();
        order(&mut v, 0, &["a", "b", "c"]);
        assert!(order(&mut v, 60_000, &["d", "b", "c"]).is_empty());
        assert_eq!(order(&mut v, 90_000, &["d", "b", "c"]), ["a"]);
        assert!(order(&mut v, 120_000, &["d", "b", "c"]).is_empty());
    }

    #[test]
    fn two_of_three_replaced_at_once_never_drops_the_survivor() {
        // Dec 19: you die, two pets are summoned anew, the warder answers last.
        let mut v = PetVoices::default();
        order(&mut v, 0, &["a", "b", "warder"]);
        assert!(order(&mut v, 60_000, &["c", "d", "warder"]).is_empty());
        assert_eq!(order(&mut v, 90_000, &["c", "d", "warder"]), ["a", "b"]);
    }

    #[test]
    fn a_pet_that_was_not_asked_but_is_fighting_stays() {
        let mut v = PetVoices::default();
        order(&mut v, 0, &["a", "b"]);
        // `c` is summoned, then ordered alone from the pet window while the others fight on.
        assert!(order(&mut v, 60_000, &["c"]).is_empty());
        v.acted("a", 70_000);
        assert_eq!(order(&mut v, 90_000, &["c"]), ["b"]);
        // …and it is still on notice: silent AND idle through the next order, it goes.
        assert_eq!(order(&mut v, 120_000, &["c"]), ["a"]);
    }

    #[test]
    fn a_newcomer_reaches_back_to_the_order_before_it() {
        let mut v = PetVoices::default();
        order(&mut v, 0, &["a"]);
        assert_eq!(v.asked_before(0), None);
        order(&mut v, 60_000, &["a", "b"]);
        assert_eq!(v.asked_before(60_000), Some(0));
        // A leader answer is not an order, so the last order itself is the bound.
        v.claim("c", 90_000, false);
        assert_eq!(v.asked_before(90_000), Some(60_000));
    }

    #[test]
    fn pets_nobody_orders_are_bounded() {
        let mut v = PetVoices::default();
        for (i, name) in ["a", "b", "c"].iter().enumerate() {
            assert!(v.claim(name, i as i64 * 60_000, false).is_empty());
        }
        assert_eq!(v.claim("d", 300_000, false), ["a"]);
    }

    #[test]
    fn a_pet_bound_by_a_buff_waits_for_an_order_before_anyone_is_judged() {
        let mut v = PetVoices::default();
        order(&mut v, 0, &["a"]);
        assert!(v.claim("b", 60_000, false).is_empty());
        // The first order after it is the question, not the verdict.
        assert!(order(&mut v, 90_000, &["b", "a"]).is_empty());
        assert!(order(&mut v, 120_000, &["b", "a"]).is_empty());
        assert_eq!(v.pets.len(), 2);
    }

    #[test]
    fn a_dead_pet_is_forgotten_and_an_unordered_one_is_never_judged_alone() {
        let mut v = PetVoices::default();
        order(&mut v, 0, &["a", "b"]);
        v.remove("a");
        assert!(order(&mut v, 60_000, &["b"]).is_empty());
        // No newcomer, so silence proves nothing: one pet was sent in alone.
        order(&mut v, 90_000, &["a", "b"]);
        order(&mut v, 120_000, &["a", "b"]);
        assert!(order(&mut v, 150_000, &["b"]).is_empty());
        assert!(order(&mut v, 180_000, &["b"]).is_empty());
    }

    #[test]
    fn a_pet_buff_never_binds_you_or_something_you_have_hit() {
        let mut st = EngineState::new();
        st.set_player_name("Primitive");
        st.note_struck("a drolvarg sentry");
        assert!(could_be_your_pet(&st, "Jeber"));
        assert!(!could_be_your_pet(&st, "Primitive"));
        assert!(!could_be_your_pet(&st, "A drolvarg sentry"));
    }
}
