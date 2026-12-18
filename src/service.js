import { getEmbedder } from "./engine/embeddings.js";
import { adaptMix } from "./engine/exploration.js";
import { characterText, extractTraitsFromText, toFeatures } from "./engine/featureExtraction.js";
import { RecommendationEngine } from "./engine/index.js";
import { DEFAULT_MIX, FAMILIES, FEEDBACK_VALUES, createCharacter } from "./engine/models.js";
import {
  LIKED_MIN,
  buildStates,
  clusterTastes,
  learnTraitWeights,
  maturity,
  signals,
  stateSignal,
} from "./engine/preferenceLearning.js";

export class NotFoundError extends Error {
  constructor(message) {
    super(message);
    this.name = "NotFoundError";
  }
}

export class ValidationError extends Error {
  constructor(message) {
    super(message);
    this.name = "ValidationError";
  }
}

const TRAIT_KEY_RE = /^[a-z_]{2,30}:[a-z0-9_]{1,60}$/;

export class RecommendationService {
  constructor(repo, engine = null, embedder = null) {
    this.repo = repo;
    this.engine = engine || new RecommendationEngine();
    this.embedder = embedder || getEmbedder();
    this.repo.useEmbeddingModel(this.embedder.name);
  }

  searchCharacters(q = null, limit = 50, offset = 0) {
    return this.repo.listCharacters(q, Math.max(1, Math.min(limit, 200)), Math.max(0, offset));
  }

  getCharacter(characterId) {
    const c = this.repo.getCharacter(characterId);
    if (!c) throw new NotFoundError("Personnage introuvable.");
    return c;
  }

  createCharacter(name, description = "", traits = null, imageUrl = null, source = "custom", externalId = null) {
    const cleanName = String(name || "").trim();
    if (!cleanName) throw new ValidationError("Le nom est obligatoire.");
    if (source && externalId) {
      const existing = this.repo.findByExternalId(source, externalId);
      if (existing) return existing;
    }
    let finalTraits = Array.isArray(traits) ? [...traits] : [];
    if (!finalTraits.length) {
      finalTraits = extractTraitsFromText(description);
    }
    const c = this.repo.upsertCharacter(
      createCharacter({
        id: "",
        name: cleanName,
        description,
        traits: finalTraits,
        embedding: null,
        source,
        external_id: externalId,
        image_url: imageUrl,
      })
    );
    this._embed(c);
    return c;
  }

  _embed(c) {
    const vec = this.embedder.encode(characterText(c));
    this.repo.saveEmbedding(c.id, this.embedder.name, vec);
    c.embedding = vec;
  }

  _ensureEmbeddings(chars) {
    for (const c of chars) {
      if (!c.embedding) this._embed(c);
    }
  }

  _states(userId) {
    return buildStates(this.repo.listEvents(userId));
  }

  addFavorite(userId, characterId) {
    this.getCharacter(characterId);
    if (!this._states(userId)[characterId]?.favorite) {
      this.repo.recordEvent(userId, characterId, "favorite_added", {});
    }
    this._afterInteraction(userId);
  }

  removeFavorite(userId, characterId) {
    this.getCharacter(characterId);
    if (this._states(userId)[characterId]?.favorite) {
      this.repo.recordEvent(userId, characterId, "favorite_removed", {});
    }
    this._afterInteraction(userId);
  }

  rate(userId, characterId, score) {
    this.getCharacter(characterId);
    if (typeof score !== "number" || !Number.isInteger(score) || score < 0 || score > 10) {
      throw new ValidationError("La note doit être un entier entre 0 et 10.");
    }
    const existing = this._states(userId)[characterId]?.rating ?? null;
    if (existing === score) return;
    this.repo.recordEvent(
      userId,
      characterId,
      existing ? "rating_updated" : "rating_created",
      { score }
    );
    this._afterInteraction(userId);
  }

  feedback(userId, characterId, value) {
    this.getCharacter(characterId);
    if (![...FEEDBACK_VALUES, "not_interested"].includes(value)) {
      throw new ValidationError("Valeur de feedback invalide.");
    }
    this.repo.recordEvent(userId, characterId, "feedback_changed", { value });
    this._afterInteraction(userId);
  }

  listFavorites(userId) {
    const states = this._states(userId);
    const out = [];
    for (const [cid, st] of Object.entries(states)) {
      if (st.favorite) {
        const c = this.repo.getCharacter(cid);
        if (c) out.push(c);
      }
    }
    return out.sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase()));
  }

  myState(userId, characterId) {
    return this._states(userId)[characterId] || null;
  }

  _afterInteraction(userId) {
    const byId = {};
    for (const c of this.repo.allCharacters()) byId[c.id] = c;
    const manual = this.repo.getPreferences(userId).manual_weights || {};
    const weights = learnTraitWeights(this._states(userId), byId, manual);
    this.repo.saveTraitWeights(userId, weights);
  }

  recommendations(userId, limit = 20, refresh = false) {
    limit = Math.max(1, Math.min(limit, 50));
    const events = this.repo.listEvents(userId);
    const session = this.repo.latestSession(userId);
    const fresh = session !== null && session.meta.n_events === events.length;
    if (session && fresh && !refresh) {
      return { items: session.items.slice(0, limit), meta: { ...session.meta, cached: true } };
    }

    const chars = this.repo.allCharacters();
    this._ensureEmbeddings(chars);
    const states = buildStates(events);
    const prefs = this.repo.getPreferences(userId);
    const mix = this._currentMix(userId, prefs, states);
    const manual = prefs.manual_weights || {};

    const exclude = session && fresh && refresh ? new Set(session.items.map((r) => r.character_id)) : new Set();
    let result = this.engine.recommend(chars, states, limit, mix, manual, exclude);
    if (exclude.size && result.items.length < limit) {
      result = this.engine.recommend(chars, states, limit, mix, manual, new Set());
    }

    const saved = this.repo.saveSession(userId, result.items, { ...result.meta, n_events: events.length });
    for (const r of saved.items) {
      this.repo.recordRecEvent(userId, r.id, "shown");
    }
    this.repo.saveTraitWeights(userId, result.weights);
    return { items: saved.items, meta: { ...result.meta, cached: false } };
  }

  explanation(userId, recId) {
    const rec = this.repo.getRecommendation(userId, recId);
    if (!rec) throw new NotFoundError("Recommandation introuvable.");
    this.repo.recordRecEvent(userId, recId, "opened");
    return { recommendation: rec, character: this.getCharacter(rec.character_id) };
  }

  history(userId, limit = 100) {
    return this.repo.history(userId, Math.max(1, Math.min(limit, 500)));
  }

  profile(userId) {
    const states = this._states(userId);
    const sig = signals(states);
    const byId = {};
    for (const c of this.repo.allCharacters()) byId[c.id] = c;
    const manual = this.repo.getPreferences(userId).manual_weights || {};
    const weights = learnTraitWeights(states, byId, manual);
    const ranked = Object.entries(weights).sort((a, b) => a[1].weight - b[1].weight);

    const row = ([k, w]) => ({
      trait: k,
      weight: w.weight,
      confidence: w.confidence,
      positive: w.positive_count,
      negative: w.negative_count,
    });

    const liked = Object.entries(sig)
      .filter(([cid, s]) => s >= LIKED_MIN && byId[cid])
      .map(([cid, s]) => [cid, toFeatures(byId[cid]), s]);
    const clusters = clusterTastes(liked);
    const session = this.repo.latestSession(userId);
    const sigCount = Object.keys(sig).length;

    return {
      n_signals: sigCount,
      maturity: Math.round(maturity(sigCount) * 1000) / 1000,
      favorites: Object.values(states).filter((s) => s.favorite).length,
      ratings: Object.values(states).filter((s) => s.rating !== null).length,
      top_traits: [...ranked.slice(-10)].reverse().filter(([, w]) => w.weight > 1.0).map(row),
      avoided_traits: ranked.slice(0, 10).filter(([, w]) => w.weight < 1.0).map(row),
      taste_groups: clusters.map((cl) => cl.map((c) => byId[c].name)),
      mix: this.repo.getPreferences(userId).mix || DEFAULT_MIX,
      manual_weights: manual,
      threshold: session ? session.meta.threshold ?? null : null,
    };
  }

  updateWeights(userId, weights) {
    if (!weights || typeof weights !== "object" || Object.keys(weights).length > 100) {
      throw new ValidationError("Format de poids invalide.");
    }
    const prefs = this.repo.getPreferences(userId);
    const manual = { ...(prefs.manual_weights || {}) };
    for (const [key, value] of Object.entries(weights)) {
      if (!TRAIT_KEY_RE.test(key)) {
        throw new ValidationError(`Clé de trait invalide : '${key}' (format catégorie:valeur).`);
      }
      if (value === null || value === undefined) {
        delete manual[key];
        continue;
      }
      if (typeof value !== "number" || Number.isNaN(value) || value < 0 || value > 3) {
        throw new ValidationError("Un poids doit être un nombre entre 0 et 3.");
      }
      manual[key] = value;
    }
    prefs.manual_weights = manual;
    this.repo.setPreferences(userId, prefs);
    this._afterInteraction(userId);
    return this.profile(userId);
  }

  _currentMix(userId, prefs, states) {
    const mix = prefs.mix || { ...DEFAULT_MIX };
    const stats = {};
    for (const f of FAMILIES) stats[f] = [0, 0];
    const seen = new Set();
    for (const [, rec] of this.repo.history(userId, 500)) {
      if (seen.has(rec.character_id) || !stats[rec.category]) continue;
      const st = states[rec.character_id];
      if (!st || !st.interacted) continue;
      seen.add(rec.character_id);
      stats[rec.category][0] += 1;
      stats[rec.category][1] += (stateSignal(st) || 0) >= 0.3 ? 1 : 0;
    }
    const next = adaptMix(mix, stats);
    if (JSON.stringify(next) !== JSON.stringify(mix)) {
      prefs.mix = next;
      this.repo.setPreferences(userId, prefs);
    }
    return next;
  }
}
