const JIKAN_BASE = "https://api.jikan.moe/v4";
const MIN_INTERVAL_MS = 400;

export class JikanError extends Error {
  constructor(message, status = 502) {
    super(message);
    this.name = "JikanError";
    this.status = status;
  }
}

let lastRequestAt = 0;
let queue = Promise.resolve();

function schedule(fn) {
  const run = async () => {
    const now = Date.now();
    const wait = Math.max(0, lastRequestAt + MIN_INTERVAL_MS - now);
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    lastRequestAt = Date.now();
    return fn();
  };
  queue = queue.then(run, run);
  return queue;
}

async function jikanFetch(path) {
  return schedule(async () => {
    let res;
    try {
      res = await fetch(`${JIKAN_BASE}${path}`, {
        headers: { Accept: "application/json", "User-Agent": "WaifuRecommendationEngine/1.0" },
        signal: AbortSignal.timeout(10000),
      });
    } catch (err) {
      throw new JikanError("Impossible de joindre l'API Jikan (réseau indisponible ou délai dépassé).", 502);
    }
    if (res.status === 429) {
      throw new JikanError("Limite de débit Jikan atteinte, réessaie dans un instant.", 429);
    }
    if (!res.ok) {
      throw new JikanError(`Erreur API Jikan (${res.status}).`, 502);
    }
    return res.json();
  });
}

function cleanAbout(text) {
  if (!text) return "";
  return String(text)
    .replace(/\r\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/\(Source:[^)]+\)\s*$/i, "")
    .trim()
    .slice(0, 4000);
}

export function mapJikanCharacter(raw) {
  const imageUrl = raw?.images?.jpg?.image_url || raw?.images?.webp?.image_url || null;
  const safeImage = imageUrl && /^https?:\/\//.test(imageUrl) ? imageUrl : null;
  return {
    mal_id: Number(raw.mal_id),
    name: String(raw.name || "").trim(),
    name_kanji: raw.name_kanji || null,
    description: cleanAbout(raw.about),
    image_url: safeImage,
    favorites: Number(raw.favorites || 0),
    url: raw.url || null,
  };
}

export async function searchJikanCharacters(q = "", limit = 12) {
  const clamped = Math.max(1, Math.min(25, Number(limit) || 12));
  const cleanQ = String(q || "").trim();
  const path = cleanQ
    ? `/characters?q=${encodeURIComponent(cleanQ)}&order_by=favorites&sort=desc&limit=${clamped}`
    : `/top/characters?limit=${clamped}`;
  const json = await jikanFetch(path);
  return (json.data || []).filter((r) => r && r.mal_id && r.name).map(mapJikanCharacter);
}

export async function fetchJikanCharacterById(malId) {
  const id = Number(malId);
  if (!Number.isInteger(id) || id <= 0) {
    throw new Error("mal_id invalide.");
  }
  const json = await jikanFetch(`/characters/${id}`);
  if (!json?.data) throw new Error("Personnage Jikan introuvable.");
  return mapJikanCharacter(json.data);
}
