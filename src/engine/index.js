import { dynamicThreshold } from "./dynamicThreshold.js";
import { buildExplanation } from "./explanations.js";
import { classify, mixCounts, relevance, select } from "./exploration.js";
import { toFeatures, traitKeys } from "./featureExtraction.js";
import { DEFAULT_MIX } from "./models.js";
import {
  DISLIKED_MAX,
  LIKED_MIN,
  clusterTastes,
  learnTraitWeights,
  maturity,
  positiveKeys,
  signals,
} from "./preferenceLearning.js";
import { computeParts } from "./ranking.js";
import { pairwiseSimilarity, traitSimilarity } from "./similarity.js";

const NOT_INTERESTED_BLOCK = 0.85;

export class RecommendationEngine {
  static VERSION = "1.0.0";

  constructor(mmrLambda = 0.7) {
    this.mmrLambda = mmrLambda;
  }

  recommend(characters, states, limit = 20, mix = null, manualWeights = null, excludeIds = null) {
    mix = mix || DEFAULT_MIX;
    const byId = {};
    const feats = {};
    for (const c of characters) {
      byId[c.id] = c;
      feats[c.id] = toFeatures(c);
    }

    const sig = signals(states);
    const sigCount = Object.keys(sig).length;
    const mat = maturity(sigCount);
    const weights = learnTraitWeights(states, byId, manualWeights);

    const makeRef = (cid) => {
      const c = byId[cid];
      return { id: cid, name: c.name, feat: feats[cid], emb: c.embedding, signal: sig[cid] };
    };

    const liked = Object.entries(sig)
      .filter(([cid, s]) => s >= LIKED_MIN && byId[cid])
      .map(([cid]) => makeRef(cid));
    const disliked = Object.entries(sig)
      .filter(([cid, s]) => s <= DISLIKED_MAX && byId[cid])
      .map(([cid]) => makeRef(cid));
    const blocked = Object.entries(states)
      .filter(([cid, st]) => st.not_interested && byId[cid])
      .map(([cid]) => feats[cid]);

    const explored = new Set();
    for (const cid of Object.keys(sig)) {
      if (feats[cid]) {
        for (const k of traitKeys(feats[cid])) explored.add(k);
      }
    }
    const positive = positiveKeys(weights);

    const skip = new Set(excludeIds || []);
    for (const [cid, st] of Object.entries(states)) {
      if (st.interacted) skip.add(cid);
    }

    const scored = [];
    for (const c of characters) {
      if (skip.has(c.id)) continue;
      const f = feats[c.id];
      const isBlocked = blocked.some((bf) => {
        const [s] = traitSimilarity(f, bf);
        return s !== null && s >= NOT_INTERESTED_BLOCK;
      });
      if (isBlocked) continue;

      const parts = computeParts(f, c.embedding, liked, disliked, weights, explored, mat);
      const keys = traitKeys(f);
      const family = classify(parts, keys, positive);
      scored.push({
        id: c.id,
        family,
        score: parts.score,
        relevance: relevance(family, parts),
        parts,
        feat: f,
        emb: c.embedding,
      });
    }

    const thr = dynamicThreshold(sigCount, scored.map((x) => x.score), limit);
    const freeMin = Math.max(30.0, thr - 20.0);
    const kept = scored.filter((x) => x.score >= (x.family === "free_exploration" ? freeMin : thr));

    const cache = new Map();
    const index = {};
    for (const x of kept) index[x.id] = x;

    const sim = (a, b) => {
      const key = a < b ? `${a}|${b}` : `${b}|${a}`;
      if (!cache.has(key)) {
        const xa = index[a];
        const xb = index[b];
        cache.set(key, pairwiseSimilarity(xa.feat, xa.emb, xb.feat, xb.emb));
      }
      return cache.get(key);
    };

    const chosen = select(kept, limit, mix, sim, this.mmrLambda);
    const refs = {};
    for (const r of liked) refs[r.id] = r;

    const items = chosen.map((x) => {
      let perGroup = {};
      let nearName = null;
      if (x.parts.nearest.length) {
        const nid = x.parts.nearest[0][0];
        nearName = byId[nid].name;
        [, , perGroup] = traitSimilarity(x.feat, refs[nid].feat);
      }
      const shared = [...traitKeys(x.feat)].filter((k) => positive.has(k)).sort();
      const [reasons, text] = buildExplanation(x.family, perGroup, nearName, shared, x.parts.new_keys);
      return {
        id: null,
        character_id: x.id,
        compatibility: Math.round(x.score * 10) / 10,
        confidence: Math.round(x.parts.confidence * 100 * 10) / 10,
        category: x.family,
        reasons,
        text,
        parts: {
          C: x.parts.C,
          E: x.parts.E,
          P: x.parts.P,
          D: x.parts.D,
          confidence: x.parts.confidence,
          score: x.parts.score,
        },
        model_version: RecommendationEngine.VERSION,
      };
    });

    const clusters = clusterTastes(liked.map((r) => [r.id, r.feat, r.signal]));
    const meta = {
      threshold: thr,
      maturity: Math.round(mat * 1000) / 1000,
      n_signals: sigCount,
      n_candidates: scored.length,
      n_selected: items.length,
      mix: mixCounts(limit, mix),
      taste_clusters: clusters,
      ranker: null,
    };

    return { items, meta, weights };
  }
}
