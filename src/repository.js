import crypto from "node:crypto";
import { uuidv5Url } from "./security.js";

export class InMemoryRepository {
  constructor(characters = []) {
    this.characters = new Map();
    for (const c of characters) {
      this.characters.set(c.id, c);
    }
    this.embeddings = new Map();
    this.events = new Map();
    this.weights = new Map();
    this.prefs = new Map();
    this.sessions = new Map();
    this.recEvents = [];
    this.discord = new Map();
    this._eid = 0;
  }

  useEmbeddingModel() {
    // No-op for in-memory store
  }

  listCharacters(q = null, limit = 50, offset = 0) {
    let items = [...this.characters.values()].sort((a, b) =>
      a.name.toLowerCase().localeCompare(b.name.toLowerCase())
    );
    if (q) {
      const ql = q.toLowerCase();
      items = items.filter((c) => c.name.toLowerCase().includes(ql));
    }
    return items.slice(offset, offset + limit);
  }

  allCharacters() {
    return [...this.characters.values()];
  }

  getCharacter(characterId) {
    return this.characters.get(characterId) || null;
  }

  findByExternalId(source, externalId) {
    if (!source || !externalId) return null;
    for (const c of this.characters.values()) {
      if (c.source === source && c.external_id === String(externalId)) {
        return c;
      }
    }
    return null;
  }

  upsertCharacter(character) {
    if (!character.id) {
      character.id = crypto.randomUUID();
    }
    this.characters.set(character.id, character);
    return character;
  }

  saveEmbedding(characterId, modelName, vector) {
    this.embeddings.set(`${characterId}|${modelName}`, vector);
    const char = this.characters.get(characterId);
    if (char) char.embedding = vector;
  }

  recordEvent(userId, characterId, eventType, payload = {}) {
    this._eid += 1;
    const ev = {
      id: this._eid,
      user_id: userId,
      character_id: characterId,
      event_type: eventType,
      payload: { ...payload },
      created_at: new Date(),
    };
    if (!this.events.has(userId)) this.events.set(userId, []);
    this.events.get(userId).push(ev);
    return ev;
  }

  listEvents(userId) {
    return [...(this.events.get(userId) || [])];
  }

  loadTraitWeights(userId) {
    return { ...(this.weights.get(userId) || {}) };
  }

  saveTraitWeights(userId, weights) {
    this.weights.set(userId, { ...weights });
  }

  getPreferences(userId) {
    return { ...(this.prefs.get(userId) || {}) };
  }

  setPreferences(userId, prefs) {
    this.prefs.set(userId, { ...prefs });
  }

  saveSession(userId, items, meta) {
    const savedItems = items.map((r) => ({ ...r, id: r.id || crypto.randomUUID() }));
    const session = {
      id: crypto.randomUUID(),
      user_id: userId,
      created_at: new Date(),
      items: savedItems,
      meta: { ...meta },
    };
    if (!this.sessions.has(userId)) this.sessions.set(userId, []);
    this.sessions.get(userId).push(session);
    return session;
  }

  latestSession(userId) {
    const list = this.sessions.get(userId);
    return list && list.length ? list[list.length - 1] : null;
  }

  history(userId, limit = 100) {
    const rows = [];
    for (const s of this.sessions.get(userId) || []) {
      for (const r of s.items) {
        rows.push([s.created_at, r]);
      }
    }
    return rows.slice(-limit);
  }

  getRecommendation(userId, recId) {
    for (const s of this.sessions.get(userId) || []) {
      for (const r of s.items) {
        if (r.id === recId) return r;
      }
    }
    return null;
  }

  recordRecEvent(userId, recId, eventType) {
    this.recEvents.push([userId, recId, eventType, new Date()]);
  }

  resolveDiscordUser(discordId) {
    if (!this.discord.has(discordId)) {
      this.discord.set(discordId, uuidv5Url(`discord:${discordId}`));
    }
    return this.discord.get(discordId);
  }
}
