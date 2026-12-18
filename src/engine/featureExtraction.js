import { createTrait } from "./models.js";

export const GROUP_WEIGHTS = {
  personality: 0.25,
  appearance: 0.20,
  archetype: 0.20,
  behavior: 0.15,
  universe: 0.10,
  role: 0.10,
};

export const CATEGORY_GROUP = {
  personality: "personality",
  temperament: "personality",
  appearance: "appearance",
  style: "appearance",
  species: "appearance",
  archetype: "archetype",
  relational: "behavior",
  abilities: "behavior",
  universe: "universe",
  role: "role",
};

export const CATEGORY_ALIASES = {
  personnalite: "personality",
  temperament: "temperament",
  archetype: "archetype",
  apparence: "appearance",
  espece: "species",
  capacites: "abilities",
  relationnel: "relational",
  comportement: "relational",
  behavior: "relational",
  univers: "universe",
  role: "role",
  roles: "role",
};

export const VALUE_ALIASES = {
  calme: "calm",
  timide: "shy",
  energique: "energetic",
  gentille: "kind",
  determinee: "determined",
  froide: "cold",
  protectrice: "protective",
  independante: "independent",
  joueuse: "playful",
  loyale: "loyal",
  heroine: "heroine",
  rivale: "rival",
  antagoniste: "antagonist",
  intelligente: "intelligent",
  mysterieuse: "mysterious",
};

const KEYWORDS = {
  archetype: {
    tsundere: ["tsundere"],
    kuudere: ["kuudere"],
    dandere: ["dandere"],
    yandere: ["yandere"],
    deredere: ["deredere"],
  },
  personality: {
    calm: ["calm", "calme"],
    shy: ["shy", "timide"],
    energetic: ["energetic", "cheerful", "energique", "joyeuse"],
    kind: ["kind", "gentle", "gentille", "douce"],
    cold: ["cold", "aloof", "froide", "distante"],
    playful: ["playful", "joueuse"],
    intelligent: ["intelligent", "smart", "clever", "brillante"],
    determined: ["determined", "determinee"],
    mysterious: ["mysterious", "mysterieuse"],
  },
  relational: {
    protective: ["protective", "protectrice"],
    independent: ["independent", "independante"],
    loyal: ["loyal", "loyale"],
  },
  species: {
    elf: ["elf", "elfe"],
    demon: ["demon", "demone", "devil"],
    android: ["android", "androide", "robot", "cyborg"],
    vampire: ["vampire"],
    catgirl: ["catgirl", "neko"],
    human: ["human", "humaine", "girl", "woman"],
  },
  universe: {
    fantasy: ["magic", "magical", "mage", "witch", "knight", "kingdom", "sword", "fantasy", "dragon", "guild"],
    science_fiction: ["space", "spaceship", "cyber", "mecha", "futuristic", "laboratory", "scientist", "sci-fi"],
    contemporary: ["high school", "school", "academy", "student", "club", "tokyo", "japan"],
    historical: ["samurai", "shrine", "edo", "imperial", "historical"],
  },
  role: {
    heroine: ["protagonist", "heroine", "main character"],
    rival: ["rival"],
    antagonist: ["antagonist", "villain", "enemy"],
    friend: ["childhood friend", "classmate", "ally"],
  },
};

const COLORS = {
  purple: ["purple", "violet", "violette", "violets", "mauve"],
  blue: ["blue", "bleu", "bleue", "bleus"],
  pink: ["pink", "rose", "roses"],
  blonde: ["blonde", "blond", "blondes", "yellow", "jaune"],
  black: ["black", "noir", "noire", "noirs"],
  white: ["white", "silver", "blanc", "blanche", "argent"],
  red: ["red", "rouge", "rouges"],
  green: ["green", "vert", "verte"],
  brown: ["brown", "brun", "brune", "marron"],
  orange: ["orange"],
};

export function stripAccents(text) {
  return String(text || "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "");
}

export function normalizeValue(value) {
  const v = stripAccents(value)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
  return VALUE_ALIASES[v] || v;
}

export function normalizeCategory(category) {
  const c = stripAccents(category)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
  return CATEGORY_ALIASES[c] || c;
}

export function normalizeTrait(t) {
  return createTrait(
    normalizeCategory(t.category),
    normalizeValue(t.value),
    Math.max(0.0, Math.min(1.0, t.intensity ?? 1.0)),
    Math.max(0.0, Math.min(1.0, t.confidence ?? 1.0)),
    t.provenance || "manual"
  );
}

export function toFeatures(character) {
  const out = {};
  for (const raw of character.traits || []) {
    const t = normalizeTrait(raw);
    const group = CATEGORY_GROUP[t.category];
    if (!group || !t.value) continue;
    if (!out[group]) out[group] = {};
    const prev = out[group][t.key];
    if (!prev || t.intensity > prev[0]) {
      out[group][t.key] = [t.intensity, t.confidence];
    }
  }
  return out;
}

export function traitKeys(features) {
  const keys = new Set();
  for (const g of Object.values(features)) {
    for (const k of Object.keys(g)) {
      keys.add(k);
    }
  }
  return keys;
}

export function dataQuality(features) {
  const groups = Object.keys(features);
  if (!groups.length) return 0.0;
  const totalW = Object.values(GROUP_WEIGHTS).reduce((a, b) => a + b, 0);
  const coverage = groups.reduce((acc, g) => acc + (GROUP_WEIGHTS[g] || 0), 0) / totalW;
  const confs = [];
  for (const g of Object.values(features)) {
    for (const [, conf] of Object.values(g)) {
      confs.push(conf);
    }
  }
  const avgConf = confs.reduce((a, b) => a + b, 0) / confs.length;
  return coverage * avgConf;
}

export function characterText(character) {
  const traits = (character.traits || []).map((t) => String(t.value).replace(/_/g, " ")).join(" ");
  return `${character.description || ""} ${traits}`.trim();
}

export function extractTraitsFromText(text, confidence = 0.6) {
  if (!text) return [];
  const t = " " + stripAccents(text).toLowerCase().replace(/[^a-z0-9]+/g, " ") + " ";
  const found = [];
  for (const [cat, table] of Object.entries(KEYWORDS)) {
    for (const [value, words] of Object.entries(table)) {
      if (words.some((w) => t.includes(` ${w} `))) {
        found.push(createTrait(cat, value, 1.0, confidence, "auto"));
      }
    }
  }
  for (const [color, words] of Object.entries(COLORS)) {
    for (const w of words) {
      const re1 = new RegExp(` ${w} (hair|haired)\\b`);
      const re2 = new RegExp(` cheveux ${w} `);
      const re3 = new RegExp(` cheveux (longs |courts )?${w} `);
      if (re1.test(t) || re2.test(t) || re3.test(t)) {
        found.push(createTrait("appearance", `${color}_hair`, 1.0, confidence, "auto"));
        break;
      }
    }
  }
  const seen = new Set();
  const unique = [];
  for (const tr of found) {
    if (!seen.has(tr.key)) {
      seen.add(tr.key);
      unique.push(tr);
    }
  }
  return unique;
}
