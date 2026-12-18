import { GROUP_WEIGHTS } from "./featureExtraction.js";

export function groupSimilarity(a, b) {
  if (!a || !b || !Object.keys(a).length || !Object.keys(b).length) {
    return [null, 0.0];
  }
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  let inter = 0.0;
  for (const k of keys) {
    const va = a[k] ? a[k][0] : 0.0;
    const vb = b[k] ? b[k][0] : 0.0;
    inter += Math.min(va, vb);
  }
  const valsA = Object.values(a);
  const valsB = Object.values(b);
  const total = valsA.reduce((s, v) => s + v[0], 0) + valsB.reduce((s, v) => s + v[0], 0);
  const sim = total > 0 ? (2 * inter) / total : 0.0;
  const confSum = valsA.reduce((s, v) => s + v[1], 0) + valsB.reduce((s, v) => s + v[1], 0);
  const conf = confSum / (valsA.length + valsB.length);
  return [sim, conf];
}

export function traitSimilarity(fa, fb, weights = GROUP_WEIGHTS) {
  let num = 0.0;
  let den = 0.0;
  let conf = 0.0;
  const perGroup = {};
  const totalWeight = Object.values(weights).reduce((a, b) => a + b, 0);

  for (const [group, w] of Object.entries(weights)) {
    const [sim, c] = groupSimilarity(fa[group], fb[group]);
    if (sim === null) continue;
    perGroup[group] = sim;
    num += w * sim;
    den += w;
    conf += w * c;
  }
  if (den === 0) return [null, 0.0, perGroup];
  const coverage = den / totalWeight;
  return [num / den, (conf / den) * coverage, perGroup];
}

export function cosine(a, b) {
  if (!a || !b || a.length !== b.length) return 0.0;
  let dot = 0.0;
  let na = 0.0;
  let nb = 0.0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  na = Math.sqrt(na);
  nb = Math.sqrt(nb);
  return na > 0 && nb > 0 ? dot / (na * nb) : 0.0;
}

export function pairwiseSimilarity(fa, ea, fb, eb) {
  const [sim] = traitSimilarity(fa, fb);
  const parts = [];
  if (sim !== null) parts.push(sim);
  if (ea && eb) parts.push(Math.max(0.0, cosine(ea, eb)));
  return parts.length ? parts.reduce((a, b) => a + b, 0) / parts.length : 0.0;
}
