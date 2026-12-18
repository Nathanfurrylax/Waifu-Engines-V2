export function mmr(candidates, sim, k, lam = 0.7, selected = null) {
  const pool = [...candidates];
  const chosen = [];
  const reference = [...(selected || [])];

  while (pool.length && chosen.length < k) {
    const refs = [...reference, ...chosen];
    let bestIdx = 0;
    let bestVal = -Infinity;
    for (let i = 0; i < pool.length; i++) {
      const c = pool[i];
      let redundancy = 0.0;
      for (const s of refs) {
        const sc = sim(c.id, s.id);
        if (sc > redundancy) redundancy = sc;
      }
      const val = lam * (c.relevance / 100.0) - (1 - lam) * redundancy;
      if (val > bestVal) {
        bestVal = val;
        bestIdx = i;
      }
    }
    chosen.push(pool.splice(bestIdx, 1)[0]);
  }
  return chosen;
}
