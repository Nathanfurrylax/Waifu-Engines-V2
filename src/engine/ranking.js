import { dataQuality } from "./featureExtraction.js";
import { weightToAffinity } from "./preferenceLearning.js";
import { cosine, traitSimilarity } from "./similarity.js";

export const SCORE_COEF = { C: 0.35, E: 0.20, P: 0.30, D: 0.15 };
export const EXPLORATION_GROUPS = ["archetype", "universe", "role", "appearance"];

export function globalScore(C, E, P, D) {
  const vals = { C, E, P, D };
  const used = Object.entries(vals).filter(([, v]) => v !== null && v !== undefined);
  if (!used.length) return 0.0;
  const total = used.reduce((acc, [k]) => acc + SCORE_COEF[k], 0);
  const s = used.reduce((acc, [k, v]) => acc + SCORE_COEF[k] * v, 0) / total;
  return Math.round(100 * Math.max(0.0, Math.min(1.0, s)) * 100) / 100;
}

function weightedTop(pairs, k) {
  const top = [...pairs].sort((a, b) => b[0] - a[0]).slice(0, k);
  const den = top.reduce((acc, [, r]) => acc + r.signal, 0);
  if (!top.length || den <= 0) return [null, []];
  const score = top.reduce((acc, [s, r]) => acc + s * r.signal, 0) / den;
  const nearest = top.map(([s, r]) => [r.id, Math.round(s * 10000) / 10000]);
  return [score, nearest];
}

export function computeParts(candFeat, candEmb, liked, disliked, weights, exploredKeys, maturity, k = 3) {
  const parts = {
    C: null,
    E: null,
    P: null,
    D: null,
    confidence: 0.0,
    score: 0.0,
    nearest: [],
    new_keys: [],
  };

  // C : similarité de traits avec les favoris les plus proches
  const pairs = [];
  const confs = [];
  for (const r of liked) {
    const [sim, conf] = traitSimilarity(candFeat, r.feat);
    if (sim !== null) {
      pairs.push([sim, r]);
      confs.push([sim, conf]);
    }
  }
  let [C, nearest] = weightedTop(pairs, k);
  if (C !== null) {
    let worst = 0.0;
    for (const r of disliked) {
      const [sim] = traitSimilarity(candFeat, r.feat);
      if (sim !== null && sim > 0.4) {
        worst = Math.max(worst, 0.6 * (sim - 0.4) * Math.abs(r.signal));
      }
    }
    C = Math.max(0.0, C - worst);
  }
  parts.C = C;
  parts.nearest = nearest;

  // E : similarité sémantique (embeddings)
  if (candEmb) {
    const epairs = liked
      .filter((r) => r.emb)
      .map((r) => [Math.max(0.0, cosine(candEmb, r.emb)), r]);
    const [E] = weightedTop(epairs, k);
    parts.E = E;
  }

  // P : correspondance avec le profil appris
  let num = 0.0;
  let den = 0.0;
  for (const group of Object.values(candFeat)) {
    for (const [key, [intensity, conf]] of Object.entries(group)) {
      const w = weights[key] ? weights[key].weight : 1.0;
      num += weightToAffinity(w) * intensity * conf;
      den += intensity * conf;
    }
  }
  parts.P = den > 0 ? num / den : null;

  // D : potentiel de découverte
  const candKeys = new Set();
  for (const g of EXPLORATION_GROUPS) {
    for (const key of Object.keys(candFeat[g] || {})) {
      candKeys.add(key);
    }
  }
  if (candKeys.size > 0) {
    const newKeys = [...candKeys].filter((key) => !exploredKeys.has(key)).sort();
    parts.new_keys = newKeys;
    const familiarity = parts.P !== null ? parts.P : 0.5;
    parts.D = (newKeys.length / candKeys.size) * (0.4 + 0.6 * familiarity);
  }

  // Confiance
  let data = 0.0;
  if (confs.length) {
    const topConf = [...confs].sort((a, b) => b[0] - a[0]).slice(0, k).map(([, c]) => c);
    data = topConf.reduce((a, b) => a + b, 0) / topConf.length;
  } else {
    data = dataQuality(candFeat);
  }
  parts.confidence = Math.round(data * (0.4 + 0.6 * maturity) * 10000) / 10000;
  parts.score = globalScore(parts.C, parts.E, parts.P, parts.D);
  return parts;
}
