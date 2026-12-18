import { mmr } from "./diversification.js";
import { DEFAULT_MIX, DIRECT, FAMILIES, FREE, NEIGHBOR } from "./models.js";

export const DIRECT_MIN_C = 0.40;
const FALLBACK = {
  [DIRECT]: [NEIGHBOR, FREE],
  [NEIGHBOR]: [FREE, DIRECT],
  [FREE]: [NEIGHBOR, DIRECT],
};

export function classify(parts, candKeys, positive) {
  if (parts.C !== null && parts.C >= DIRECT_MIN_C) return DIRECT;
  if (parts.C !== null && parts.new_keys.length > 0) {
    for (const k of candKeys) {
      if (positive.has(k)) return NEIGHBOR;
    }
  }
  return FREE;
}

export function relevance(family, parts) {
  if (family === FREE) {
    const d = parts.D !== null ? parts.D : 0.0;
    return 0.6 * 100 * d + 0.4 * parts.score;
  }
  return parts.score;
}

export function mixCounts(limit = 20, mix = DEFAULT_MIX) {
  const total = Object.values(mix).reduce((a, b) => a + b, 0) || 1.0;
  const d = Math.round((limit * (mix[DIRECT] || 0)) / total);
  let n = Math.round((limit * (mix[NEIGHBOR] || 0)) / total);
  n = Math.min(n, limit - d);
  return { [DIRECT]: d, [NEIGHBOR]: n, [FREE]: Math.max(0, limit - d - n) };
}

function interleave(chosen) {
  const by = {};
  for (const f of FAMILIES) {
    by[f] = chosen.filter((c) => c.family === f).sort((a, b) => b.score - a.score);
  }
  const out = [];
  while (FAMILIES.some((f) => by[f].length > 0)) {
    for (const f of FAMILIES) {
      if (by[f].length > 0) {
        out.push(by[f].shift());
      }
    }
  }
  return out;
}

export function select(cands, limit, mix, sim, lam = 0.7) {
  const pools = {};
  for (const f of FAMILIES) {
    pools[f] = cands.filter((c) => c.family === f).sort((a, b) => b.relevance - a.relevance);
  }
  const counts = mixCounts(limit, mix);
  const chosen = [];
  for (const fam of FAMILIES) {
    const picked = mmr(pools[fam], sim, counts[fam], lam, chosen);
    chosen.push(...picked);
    const pickedSet = new Set(picked);
    pools[fam] = pools[fam].filter((c) => !pickedSet.has(c));
  }
  for (const fam of FAMILIES) {
    let missing = counts[fam] - chosen.filter((c) => c.family === fam).length;
    for (const src of FALLBACK[fam]) {
      if (missing <= 0) break;
      const picked = mmr(pools[src], sim, missing, lam, chosen);
      chosen.push(...picked);
      const pickedSet = new Set(picked);
      pools[src] = pools[src].filter((c) => !pickedSet.has(c));
      missing -= picked.length;
    }
  }
  return interleave(chosen);
}

export function adaptMix(mix, stats, step = 0.05, minShare = 0.10, minShown = 10) {
  const rates = {};
  for (const f of FAMILIES) {
    if (stats[f] && stats[f][0] >= minShown) {
      rates[f] = stats[f][1] / stats[f][0];
    }
  }
  const entries = Object.entries(rates);
  if (entries.length < 2) return { ...mix };
  entries.sort((a, b) => b[1] - a[1]);
  const [best, bestRate] = entries[0];
  const [worst, worstRate] = entries[entries.length - 1];
  if (best === worst || bestRate - worstRate < 0.1 || (mix[worst] ?? 0) - step < minShare) {
    return { ...mix };
  }
  const next = { ...mix };
  next[best] += step;
  next[worst] -= step;
  const total = Object.values(next).reduce((a, b) => a + b, 0);
  const out = {};
  for (const [f, v] of Object.entries(next)) {
    out[f] = Math.round((v / total) * 10000) / 10000;
  }
  return out;
}
