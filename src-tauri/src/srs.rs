// FSRS-6 scheduling with the official Rust crate (fsrs-rs). The crate only does the memory model,
// so learning steps, fuzz and the maximum interval are applied here, the way ts-fsrs did before.
use fsrs::{ComputeParametersInput, ComputeParametersVersion, FSRSItem, FSRSReview, MemoryState, FSRS, FSRS6_DEFAULT_PARAMETERS};
use serde::{Deserialize, Serialize};

const DAY: i64 = 86_400_000;
const MIN: f64 = 60_000.0;
const NEW: u8 = 0;
const LEARNING: u8 = 1;
const REVIEW: u8 = 2;
const RELEARNING: u8 = 3;

/// Same fields as the card's `srs` object in the app (ts-fsrs's Card), with dates as ms.
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
pub struct Card {
    pub due: i64,
    pub stability: f64,
    pub difficulty: f64,
    pub scheduled_days: i64,
    pub reps: u32,
    pub lapses: u32,
    pub learning_steps: usize,
    pub state: u8,
    #[serde(default)]
    pub last_review: Option<i64>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Opts {
    pub retention: f32,
    /// Steps in minutes.
    pub learning_steps: Vec<f64>,
    pub relearning_steps: Vec<f64>,
    pub max_interval: i64,
    pub fuzz: bool,
    /// 21 FSRS-6 parameters, or none for the defaults.
    pub params: Option<Vec<f32>>,
}

fn model(o: &Opts) -> Result<FSRS, String> {
    let w = o.params.clone().filter(|w| w.len() == 21).unwrap_or_else(|| FSRS6_DEFAULT_PARAMETERS.to_vec());
    FSRS::new(&clip(&w, o.relearning_steps.len())).map_err(|e| e.to_string())
}

/// FSRS-6 parameter bounds (the crate's clipper is private). With 2+ relearning steps,
/// w17/w18 get a lower ceiling so short-term reviews can't inflate stability, as in ts-fsrs and Anki.
fn clip(w: &[f32], relearning_steps: usize) -> Vec<f32> {
    let mut b: [(f32, f32); 21] = [
        (0.001, 100.0), (0.001, 100.0), (0.001, 100.0), (0.001, 100.0), (1.0, 10.0), (0.001, 4.0), (0.001, 4.0),
        (0.001, 0.75), (0.0, 4.5), (0.0, 0.8), (0.001, 3.5), (0.001, 5.0), (0.001, 0.25), (0.001, 0.9), (0.0, 4.0),
        (0.0, 1.0), (1.0, 6.0), (0.0, 2.0), (0.0, 2.0), (0.01, 0.8), (0.1, 0.8),
    ];
    let at = |i: usize| w[i].clamp(b[i].0, b[i].1) as f64;
    if relearning_steps > 1 {
        let v = -(at(11).ln() + (2f64.powf(at(13)) - 1.0).ln() + at(14) * 0.3) / relearning_steps as f64;
        let ceiling = ((v.max(0.0).sqrt() * 1e8).round() / 1e8).clamp(0.01, 2.0) as f32;
        b[17].1 = ceiling;
        b[18].1 = ceiling;
    }
    w.iter().zip(b).map(|(x, (lo, hi))| x.clamp(lo, hi)).collect()
}

/// (minutes, next step) per grade 1-4, like ts-fsrs's calculateLearningSteps.
fn step_table(o: &Opts, state: u8, cur: usize) -> [Option<(f64, usize)>; 4] {
    let steps = if state == RELEARNING || state == REVIEW { &o.relearning_steps } else { &o.learning_steps };
    let mut t = [None; 4];
    if cur >= steps.len() {
        return t;
    }
    if state == REVIEW {
        t[0] = Some((steps[cur], 0));
        return t;
    }
    let first = steps[0];
    let second = steps.get(1).copied();
    t[0] = Some((first, 0));
    t[1] = Some((second.map_or(first * 1.5, |s| (first + s) / 2.0), cur));
    if let Some(&next) = steps.get(cur + 1) {
        if next > 0.0 {
            t[2] = Some((next, cur + 1));
        }
    }
    t
}

fn fnv1a(s: &str) -> u32 {
    s.encode_utf16().fold(2_166_136_261u32, |h, c| (h ^ c as u32).wrapping_mul(16_777_619))
}

/// First value of mulberry32, in [0, 1).
fn mulberry32(seed: u32) -> f64 {
    let mut t = seed.wrapping_add(1_831_565_813);
    t = (t ^ (t >> 15)).wrapping_mul(t | 1);
    t ^= t.wrapping_add((t ^ (t >> 7)).wrapping_mul(t | 61));
    (t ^ (t >> 14)) as f64 / 4_294_967_296.0
}

struct Ctx<'a> {
    o: &'a Opts,
    f: FSRS,
    now: i64,
    elapsed: i64,
    seed: String,
}

impl Ctx<'_> {
    /// Days until the next review for this stability, fuzzed and capped.
    fn interval(&self, stability: f64) -> i64 {
        let base = self.f.next_interval(Some(stability as f32), self.o.retention, 1).round().max(1.0) as i64;
        let max = self.o.max_interval.max(1);
        if !self.o.fuzz || base < 3 {
            return base.min(max);
        }
        let ivl = base as f64;
        let delta = 1.0 + [(2.5, 7.0, 0.15), (7.0, 20.0, 0.1), (20.0, f64::INFINITY, 0.05)]
            .iter()
            .map(|&(start, end, factor)| factor * (ivl.min(end) - start).max(0.0))
            .sum::<f64>();
        let capped = ivl.min(max as f64);
        let hi = ((capped + delta).round() as i64).min(max);
        let mut lo = ((capped - delta).round() as i64).max(2);
        if capped as i64 > self.elapsed {
            lo = lo.max(self.elapsed + 1);
        }
        let lo = lo.min(hi);
        (mulberry32(fnv1a(&self.seed)) * (hi - lo + 1) as f64).floor() as i64 + lo
    }

    fn in_days(&self, c: &mut Card, days: i64) {
        c.scheduled_days = days;
        c.due = self.now + days * DAY;
    }

    /// A step under a day keeps the card in (re)learning; otherwise it graduates.
    fn apply_steps(&self, c: &mut Card, step: Option<(f64, usize)>, to_state: u8) {
        let (mins, next) = step.map_or((0.0, 0), |(m, n)| ((m.max(0.0) * 60.0).round() / 60.0, n));
        if mins > 0.0 && mins < 1440.0 {
            c.learning_steps = next;
            c.scheduled_days = 0;
            c.state = to_state;
            c.due = self.now + (mins * MIN).round() as i64;
        } else {
            c.state = REVIEW;
            if mins >= 1440.0 {
                c.learning_steps = next;
                c.due = self.now + (mins * MIN).round() as i64;
                c.scheduled_days = (mins / 1440.0).floor() as i64;
            } else {
                c.learning_steps = 0;
                let days = self.interval(c.stability);
                self.in_days(c, days);
            }
        }
    }
}

/// The card after Again, Hard, Good and Easy.
pub fn repeat(card: &Card, now: i64, o: &Opts) -> Result<[Card; 4], String> {
    let f = model(o)?;
    let fresh = card.state == NEW || card.stability <= 0.0;
    let elapsed = match card.last_review {
        Some(l) if card.state != NEW => (now.div_euclid(DAY) - l.div_euclid(DAY)).max(0), // calendar days (UTC), like ts-fsrs
        _ => 0,
    };
    let prev = (!fresh).then(|| MemoryState {
        stability: card.stability as f32,
        difficulty: card.difficulty as f32,
        stability_fast: card.stability as f32,
    });
    let ns = f.next_states(prev, o.retention, elapsed as u32).map_err(|e| e.to_string())?;
    let ctx = Ctx {
        o,
        now,
        elapsed,
        seed: format!("{}_{}_{}", now, card.reps + 1, card.difficulty * card.stability),
        f,
    };
    let mut out = [&ns.again, &ns.hard, &ns.good, &ns.easy].map(|s| Card {
        stability: round8(s.memory.stability),
        difficulty: round8(s.memory.difficulty),
        reps: card.reps + 1,
        last_review: Some(now),
        ..card.clone()
    });
    let table = step_table(o, card.state, card.learning_steps);
    if card.state == REVIEW {
        // Hard < Good < Easy, each at least a day apart, all within the maximum interval.
        let max = o.max_interval.max(1);
        let mut prev = 0;
        for c in &mut out[1..] {
            let days = ctx.interval(c.stability).max(if prev == 0 { 0 } else { prev + 1 }).min(max);
            prev = days;
            ctx.in_days(c, days);
            c.state = REVIEW;
            c.learning_steps = 0;
        }
        ctx.apply_steps(&mut out[0], table[0], RELEARNING);
        out[0].lapses += 1;
    } else {
        let to = if card.state == NEW { LEARNING } else { card.state };
        for (c, step) in out.iter_mut().zip(table) {
            ctx.apply_steps(c, step, to);
        }
    }
    Ok(out)
}

/// fsrs-rs works in f32; rounding keeps stored values tidy and close to ts-fsrs's.
fn round8(x: f32) -> f64 {
    (x as f64 * 1e8).round() / 1e8
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Log {
    pub card_id: String,
    pub rating: u32,
    /// Study-day number (days since the epoch, counted from the "next day starts at" hour).
    pub day: i64,
    pub was_new: bool,
}

/// Training items like Anki makes them: each card's history up to every review made on a later day.
/// Cards whose first review isn't in the log (e.g. imported half-way) are skipped.
pub fn items(logs: &[Log]) -> Vec<FSRSItem> {
    let mut cards: Vec<(&str, Vec<&Log>)> = Vec::new();
    for l in logs.iter().filter(|l| (1..=4).contains(&l.rating)) {
        match cards.iter_mut().find(|(id, _)| *id == l.card_id) {
            Some((_, v)) => v.push(l),
            None => cards.push((&l.card_id, vec![l])),
        }
    }
    let mut out = Vec::new();
    for (_, ls) in cards {
        if !ls[0].was_new {
            continue;
        }
        let reviews: Vec<FSRSReview> = ls
            .iter()
            .enumerate()
            .map(|(i, l)| FSRSReview { rating: l.rating, delta_t: if i == 0 { 0.0 } else { (l.day - ls[i - 1].day).max(0) as f32 } })
            .collect();
        for i in 1..reviews.len() {
            if reviews[i].delta_t > 0.0 {
                out.push(FSRSItem { reviews: reviews[..=i].to_vec() });
            }
        }
    }
    out
}

/// Parameters fitted to the review history.
pub fn optimize(logs: &[Log], relearning_steps: usize) -> Result<Vec<f32>, String> {
    let train_set = items(logs);
    if train_set.len() < 8 {
        return Err(format!("Not enough reviews yet: {} usable, need at least 8. Keep reviewing for a few weeks.", train_set.len()));
    }
    fsrs::compute_parameters(ComputeParametersInput {
        train_set,
        model_version: ComputeParametersVersion::Fsrs6,
        num_relearning_steps: Some(relearning_steps),
        ..Default::default()
    })
    .map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::Value;

    fn opts(cfg: &Value) -> Opts {
        let mins = |v: &Value| -> Vec<f64> {
            v.as_array().unwrap().iter().map(|s| {
                let s = s.as_str().unwrap();
                let n: f64 = s[..s.len() - 1].parse().unwrap();
                n * match &s[s.len() - 1..] { "m" => 1.0, "h" => 60.0, _ => 1440.0 }
            }).collect()
        };
        Opts {
            retention: cfg["retention"].as_f64().unwrap() as f32,
            learning_steps: mins(&cfg["learning"]),
            relearning_steps: mins(&cfg["relearning"]),
            max_interval: cfg["maxInterval"].as_i64().unwrap(),
            fuzz: cfg["fuzz"].as_bool().unwrap_or(false),
            params: cfg.get("w").map(|w| w.as_array().unwrap().iter().map(|x| x.as_f64().unwrap() as f32).collect()),
        }
    }

    fn empty(now: i64) -> Card {
        Card { due: now, stability: 0.0, difficulty: 0.0, scheduled_days: 0, reps: 0, lapses: 0, learning_steps: 0, state: NEW, last_review: None }
    }

    /// Same results as ts-fsrs (scripts/fsrs-golden.mjs) for 36 random review histories, 12 with fuzz.
    #[test]
    fn matches_ts_fsrs() {
        let golden: Value = serde_json::from_str(include_str!("../tests/golden.json")).unwrap();
        let mut checked = 0;
        for sc in golden.as_array().unwrap() {
            let o = opts(&sc["config"]);
            let steps = sc["steps"].as_array().unwrap();
            let mut card = empty(steps[0]["now"].as_i64().unwrap());
            for (i, st) in steps.iter().enumerate() {
                let mut want: Card = serde_json::from_value(st["card"].clone()).unwrap();
                let grade = st["grade"].as_u64().unwrap() as usize;
                let now = st["now"].as_i64().unwrap();
                if want.scheduled_days > o.max_interval {
                    // ts-fsrs forgets the cap when a card leaves (re)learning without fuzz; we always cap.
                    want.scheduled_days = o.max_interval;
                    want.due = now + o.max_interval * DAY;
                }
                let got = repeat(&card, now, &o).unwrap()[grade - 1].clone();
                let ctx = format!("config {} step {i}: got {got:?}, want {want:?}", sc["config"]);
                assert_eq!((got.state, got.due, got.scheduled_days, got.learning_steps, got.reps, got.lapses),
                    (want.state, want.due, want.scheduled_days, want.learning_steps, want.reps, want.lapses), "{ctx}");
                assert!((got.stability - want.stability).abs() <= 1e-3 * want.stability.max(1.0), "{ctx}");
                assert!((got.difficulty - want.difficulty).abs() <= 1e-3, "{ctx}");
                card = want; // continue from ts-fsrs's exact state so f32 rounding can't build up
                checked += 1;
            }
        }
        assert_eq!(checked, 36 * 14);
    }

    #[test]
    fn fuzz_stays_in_range_and_is_repeatable() {
        let o = Opts { retention: 0.9, learning_steps: vec![], relearning_steps: vec![], max_interval: 36500, fuzz: true, params: None };
        let mut c = empty(0);
        c = repeat(&c, 0, &o).unwrap()[3].clone();
        let t = c.due;
        let a = repeat(&c, t, &o).unwrap();
        assert_eq!(a, repeat(&c, t, &o).unwrap());
        let plain = repeat(&c, t, &Opts { fuzz: false, ..o }).unwrap();
        let (f, p) = (a[2].scheduled_days as f64, plain[2].scheduled_days as f64);
        assert!((f - p).abs() <= 1.0 + 0.15 * 4.5 + 0.1 * 13.0 + 0.05 * (p - 20.0).max(0.0), "{f} vs {p}");
    }

    #[test]
    fn caps_at_maximum_interval() {
        let o = Opts { retention: 0.9, learning_steps: vec![], relearning_steps: vec![], max_interval: 5, fuzz: false, params: None };
        let mut c = repeat(&empty(0), 0, &o).unwrap()[3].clone();
        for _ in 0..5 {
            c = repeat(&c, c.due, &o).unwrap()[3].clone();
            assert!(c.scheduled_days <= 5);
        }
    }

    #[test]
    fn builds_training_items() {
        let l = |id: &str, rating, day, was_new| Log { card_id: id.into(), rating, day, was_new };
        let logs = [l("a", 3, 0, true), l("a", 3, 0, false), l("a", 3, 2, false), l("b", 3, 1, false), l("b", 3, 5, false), l("a", 1, 9, false)];
        let it = items(&logs);
        assert_eq!(it.len(), 2); // "b" has no first review; a's same-day review isn't an item on its own
        assert_eq!(it[1].reviews.iter().map(|r| r.delta_t).collect::<Vec<_>>(), vec![0.0, 0.0, 2.0, 7.0]);
    }
}
