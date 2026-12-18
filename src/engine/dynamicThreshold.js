export function dynamicThreshold(
  nSignals,
  scores,
  target = 20,
  floor = 40.0,
  ceiling = 92.0,
  step = 2.5
) {
  if (!scores || !scores.length) return floor;
  const mat = Math.min(1.0, nSignals / 30);
  let thr = 55.0 + 27.0 * mat;
  const ordered = [...scores].sort((a, b) => b - a);
  const keepMax = 3 * target;
  if (ordered.length > keepMax && ordered[keepMax - 1] > thr) {
    thr = ordered[keepMax - 1];
  }
  thr = Math.min(thr, ceiling);
  while (thr > floor && scores.filter((s) => s >= thr).length < target) {
    thr -= step;
  }
  return Math.round(Math.max(floor, thr) * 10) / 10;
}
