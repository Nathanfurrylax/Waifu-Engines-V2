import { DIRECT, FREE, NEIGHBOR } from "./models.js";

export const GROUP_LABELS = {
  personality: "Personnalité",
  appearance: "Style visuel",
  archetype: "Archétype",
  behavior: "Comportement",
  universe: "Univers",
  role: "Rôle",
};

export function buildExplanation(family, perGroup, nearestName, shared, newKeys) {
  const sortedGroups = Object.entries(perGroup).sort((a, b) => b[1] - a[1]);
  const reasons = sortedGroups
    .filter(([, s]) => s > 0)
    .map(([g, s]) => ({ trait: g, similarity: Math.round(s * 100) / 100 }));

  const text = [];
  for (const [g, s] of sortedGroups.slice(0, 3)) {
    if (s >= 0.5) {
      text.push(`${GROUP_LABELS[g] || g} proche de tes favoris.`);
    }
  }
  if (nearestName && (family === DIRECT || family === NEIGHBOR)) {
    text.push(`Ressemble surtout à ${nearestName}.`);
  }
  if (shared && shared.length) {
    text.push(
      "Traits que tu apprécies : " +
        shared.slice(0, 3).map((k) => k.split(":")[1].replace(/_/g, " ")).join(", ") +
        "."
    );
  }
  if (family === NEIGHBOR && newKeys && newKeys.length) {
    text.push(
      "Une nouveauté proche de tes goûts : " +
        newKeys.slice(0, 2).map((k) => k.split(":")[1].replace(/_/g, " ")).join(", ") +
        "."
    );
  }
  if (family === FREE) {
    const names = (newKeys || []).slice(0, 3).map((k) => k.split(":")[1].replace(/_/g, " ")).join(", ");
    text.push("Sort de tes habitudes" + (names ? ` (${names})` : "") + " pour découvrir de nouveaux goûts.");
  }
  return [reasons, text];
}
