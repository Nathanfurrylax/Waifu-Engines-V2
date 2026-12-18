import { createCharacterState } from "./models.js";
import { toFeatures } from "./featureExtraction.js";
import { traitSimilarity } from "./similarity.js";

export const FEEDBACK_SIGNAL = { like: 0.6, neutral: 0.0, dislike: -0.8 };
export const NOT_INTERESTED_SIGNAL = -0.5;
export const LIKED_MIN = 0.2;
export const DISLIKED_MAX = -0.3;
export const MATURITY_FULL = 30;

export function buildStates(events) {
  const sorted = [...events].sort((a, b) => {
    const ta = new Date(a.created_at).getTime();
    const tb = new Date(b.created_at).getTime();
    if (ta !== tb) return ta - tb;
    return (a.id || 0) - (b.id || 0);
  });

  const states = {};
  for (const ev of sorted) {
    if (!states[ev.character_id]) {
      states[ev.character_id] = createCharacterState();
    }
    const st = states[ev.character_id];
    const t = ev.event_type;
    if (t === "favorite_added") {
      st.favorite = true;
    } else if (t === "favorite_removed") {
      st.favorite = false;
    } else if (t === "rating_created" || t === "rating_updated") {
      const score = Number(ev.payload?.score ?? 0);
      if (Number.isInteger(score) && score >= 1 && score <= 10) {
        st.rating = score;
      }
    } else if (t === "feedback_changed") {
      const value = ev.payload?.value;
      if (value === "not_interested") {
        st.not_interested = true;
        st.feedback = null;
      } else if (value in FEEDBACK_SIGNAL) {
        st.feedback = value;
        st.not_interested = false;
      } else if (value === null || value === undefined) {
        st.feedback = null;
      }
    } else if (t === "not_interested") {
      st.not_interested = true;
    }
  }
  return states;
}

export function stateSignal(st) {
  const parts = [];
  if (st.rating !== null && st.rating !== undefined) {
    parts.push((st.rating - 5.5) / 4.5);
  }
  if (st.feedback !== null && st.feedback !== undefined) {
    parts.push(FEEDBACK_SIGNAL[st.feedback]);
  }
  if (st.not_interested) {
    parts.push(NOT_INTERESTED_SIGNAL);
  }
  const base = parts.length ? parts.reduce((a, b) => a + b, 0) / parts.length : null;
  if (st.favorite) {
    return base === null ? 1.0 : (1.0 + base) / 2.0;
  }
  return base;
}

export function signals(states) {
  const out = {};
  for (const [cid, st] of Object.entries(states)) {
    const s = stateSignal(st);
    if (s !== null) out[cid] = s;
  }
  return out;
}

export function maturity(nSignals) {
  return Math.min(1.0, nSignals / MATURITY_FULL);
}

export function learnTraitWeights(states, charactersById, manual = null) {
  const acc = {};
  for (const [cid, s] of Object.entries(signals(states))) {
    const char = charactersById[cid];
    if (!char) continue;
    for (const group of Object.values(toFeatures(char))) {
      for (const [key, [intensity, conf]] of Object.entries(group)) {
        if (!acc[key]) acc[key] = [0.0, 0, 0, 0];
        acc[key][0] += s * intensity * conf;
        acc[key][1] += 1;
        acc[key][2] += s > 0.1 ? 1 : 0;
        acc[key][3] += s < -0.1 ? 1 : 0;
      }
    }
  }
  const weights = {};
  for (const [key, [total, n, pos, neg]] of Object.entries(acc)) {
    const avg = total / n;
    const shrink = n / (n + 2);
    const w = Math.max(0.0, Math.min(3.0, 1.0 + 2.0 * avg * shrink));
    weights[key] = {
      weight: Math.round(w * 10000) / 10000,
      confidence: Math.round((1 - Math.exp(-n / 4)) * 10000) / 10000,
      positive_count: pos,
      negative_count: neg,
    };
  }
  if (manual) {
    for (const [key, w] of Object.entries(manual)) {
      const base = weights[key] || { positive_count: 0, negative_count: 0 };
      weights[key] = {
        weight: Math.max(0.0, Math.min(3.0, Number(w))),
        confidence: 1.0,
        positive_count: base.positive_count,
        negative_count: base.negative_count,
      };
    }
  }
  return weights;
}

export function weightToAffinity(w) {
  return w <= 1 ? 0.5 * w : Math.min(1.0, 0.5 + 0.25 * (w - 1));
}

export function positiveKeys(weights, threshold = 1.3) {
  const keys = new Set();
  for (const [k, w] of Object.entries(weights)) {
    if (w.weight >= threshold) keys.add(k);
  }
  return keys;
}

export function clusterTastes(liked, threshold = 0.35) {
  const clusters = [];
  const sorted = [...liked].sort((a, b) => b[2] - a[2]);
  for (const [cid, feat] of sorted) {
    let placed = false;
    for (const cl of clusters) {
      const [sim] = traitSimilarity(feat, cl.seed);
      if (sim !== null && sim >= threshold) {
        cl.ids.push(cid);
        placed = true;
        break;
      }
    }
    if (!placed) {
      clusters.push({ seed: feat, ids: [cid] });
    }
  }
  return clusters.map((c) => c.ids);
}
