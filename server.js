import path from "node:path";
import { fileURLToPath } from "node:url";
import express from "express";
import { createTrait } from "./src/engine/models.js";
import { RecommendationEngine } from "./src/engine/index.js";
import { InMemoryRepository } from "./src/repository.js";
import {
  AuthError,
  cleanIdentifier,
  devUserId,
  verifyBotKey,
  verifySupabaseJwt,
} from "./src/security.js";
import { sampleCharacters } from "./src/seedData.js";
import { NotFoundError, RecommendationService, ValidationError } from "./src/service.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const frontendDir = path.join(__dirname, "frontend");

function isUnconfigured(val) {
  return !val || val.includes("YOUR_PROJECT_REF") || val.includes("YOUR_PUBLIC_ANON");
}

const rawAuthMode = process.env.AUTH_MODE || "dev";
const rawSupabaseUrl = process.env.SUPABASE_URL || "";
const rawSupabaseAnonKey = process.env.SUPABASE_ANON_KEY || process.env.SUPABASE_PUBLISHABLE_KEY || "";
const rawSupabaseJwtSecret = process.env.SUPABASE_JWT_SECRET || "";
const rawSupabaseJwksUrl = process.env.SUPABASE_JWKS_URL || "";

const supabaseConfigured =
  !isUnconfigured(rawSupabaseUrl) &&
  !isUnconfigured(rawSupabaseAnonKey) &&
  (!isUnconfigured(rawSupabaseJwtSecret) || !isUnconfigured(rawSupabaseJwksUrl));

const settings = {
  env: process.env.APP_ENV || "development",
  authMode: rawAuthMode === "supabase" && supabaseConfigured ? "supabase" : "dev",
  supabaseUrl: isUnconfigured(rawSupabaseUrl) ? "" : rawSupabaseUrl,
  supabaseAnonKey: isUnconfigured(rawSupabaseAnonKey) ? "" : rawSupabaseAnonKey,
  supabaseJwtSecret: isUnconfigured(rawSupabaseJwtSecret) ? "" : rawSupabaseJwtSecret,
  supabaseJwksUrl: isUnconfigured(rawSupabaseJwksUrl) ? "" : rawSupabaseJwksUrl,
  botApiKey: process.env.BOT_API_KEY || "",
  adminUserIds: new Set(
    (process.env.ADMIN_USER_IDS || "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean)
  ),
  corsOrigins: (process.env.CORS_ORIGINS || "*")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean),
};

const repo = new InMemoryRepository(sampleCharacters());
const service = new RecommendationService(repo, new RecommendationEngine());

function charOut(c, includeTraits = true) {
  const out = {
    id: c.id,
    name: c.name,
    description: c.description,
    image_url: c.image_url,
    source: c.source,
  };
  if (includeTraits) {
    out.traits = (c.traits || []).map((t) => ({
      category: t.category,
      value: t.value,
      intensity: t.intensity,
      confidence: t.confidence,
      provenance: t.provenance,
    }));
  }
  return out;
}

function recOut(r, character = null) {
  const out = {
    id: r.id,
    character_id: r.character_id,
    compatibility: r.compatibility,
    confidence: r.confidence,
    category: r.category,
    reasons: r.reasons,
    text: r.text,
    model_version: r.model_version,
  };
  if (character) {
    out.character = charOut(character, false);
  }
  return out;
}

function formatRecommendations(result) {
  return {
    items: result.items.map((r) => recOut(r, service.getCharacter(r.character_id))),
    meta: result.meta,
  };
}

async function resolveUserId(req) {
  const xBotKey = req.header("x-bot-key");
  const xDiscordId = req.header("x-discord-id");
  const xDevUser = req.header("x-dev-user");
  const authorization = req.header("authorization");

  if (xBotKey !== undefined) {
    if (!verifyBotKey(xBotKey, settings.botApiKey)) {
      throw new AuthError("Clé bot invalide.");
    }
    return repo.resolveDiscordUser(cleanIdentifier(xDiscordId, "X-Discord-Id"));
  }
  if (settings.authMode === "dev") {
    if (!xDevUser) {
      throw new AuthError("En-tête X-Dev-User requis (mode dev).");
    }
    return devUserId(xDevUser);
  }
  if (!authorization || !authorization.toLowerCase().startsWith("bearer ")) {
    throw new AuthError("Authentification requise.");
  }
  return verifySupabaseJwt(
    authorization.slice(7).trim(),
    settings.supabaseJwtSecret,
    settings.supabaseJwksUrl
  );
}

function requireAuth(req, res, next) {
  resolveUserId(req)
    .then((userId) => {
      req.userId = userId;
      next();
    })
    .catch((err) => {
      if (err instanceof AuthError) {
        res.setHeader("WWW-Authenticate", "Bearer");
        return res.status(401).json({ detail: err.message });
      }
      return next(err);
    });
}

function requireAdmin(req, res, next) {
  if (settings.authMode !== "dev" && !settings.adminUserIds.has(req.userId)) {
    return res.status(403).json({ detail: "Réservé aux administrateurs." });
  }
  return next();
}

const app = express();
app.use(express.json({ limit: "1mb" }));

app.use((req, res, next) => {
  const origin = req.header("origin");
  if (origin && (settings.corsOrigins.includes("*") || settings.corsOrigins.includes(origin))) {
    res.setHeader("Access-Control-Allow-Origin", origin);
  }
  res.setHeader("Access-Control-Allow-Methods", "GET,POST,PUT,DELETE,OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Authorization,Content-Type,X-Dev-User,X-Bot-Key,X-Discord-Id");
  if (req.method === "OPTIONS") return res.status(204).end();
  return next();
});

app.get("/health", (_req, res) => {
  res.json({ status: "ok" });
});

app.get("/public-config", (_req, res) => {
  res.json({
    supabase_url: settings.supabaseUrl,
    supabase_anon_key: settings.supabaseAnonKey,
    auth_mode: settings.authMode,
  });
});

app.get("/characters", requireAuth, (req, res) => {
  const q = typeof req.query.q === "string" ? req.query.q.slice(0, 100) : null;
  const limit = Math.max(1, Math.min(200, Number(req.query.limit) || 50));
  const offset = Math.max(0, Number(req.query.offset) || 0);
  res.json(service.searchCharacters(q, limit, offset).map((c) => charOut(c, false)));
});

app.get("/characters/:characterId", requireAuth, (req, res) => {
  const c = service.getCharacter(req.params.characterId);
  const out = charOut(c, true);
  const st = service.myState(req.userId, req.params.characterId);
  out.my_state = st
    ? {
        favorite: st.favorite,
        rating: st.rating,
        feedback: st.feedback,
        not_interested: st.not_interested,
      }
    : null;
  res.json(out);
});

app.post("/characters", requireAuth, requireAdmin, (req, res) => {
  const { name, description = "", image_url = null, traits = [] } = req.body || {};
  if (typeof name !== "string" || !name.trim() || name.length > 120) {
    throw new ValidationError("Nom invalide (1 à 120 caractères).");
  }
  if (image_url !== null && image_url !== undefined && !/^https?:\/\//.test(image_url)) {
    throw new ValidationError("image_url doit commencer par http:// ou https://.");
  }
  const parsedTraits = (Array.isArray(traits) ? traits : []).slice(0, 60).map((t) =>
    createTrait(t.category, t.value, t.intensity ?? 1.0, t.confidence ?? 1.0, "manual")
  );
  const created = service.createCharacter(name, String(description || "").slice(0, 4000), parsedTraits, image_url);
  res.status(201).json(charOut(created, true));
});

app.get("/favorites", requireAuth, (req, res) => {
  res.json(service.listFavorites(req.userId).map((c) => charOut(c, false)));
});

app.post("/favorites/:characterId", requireAuth, (req, res) => {
  service.addFavorite(req.userId, req.params.characterId);
  res.json({ ok: true });
});

app.delete("/favorites/:characterId", requireAuth, (req, res) => {
  service.removeFavorite(req.userId, req.params.characterId);
  res.json({ ok: true });
});

app.post("/ratings/:characterId", requireAuth, (req, res) => {
  service.rate(req.userId, req.params.characterId, req.body?.score);
  res.json({ ok: true });
});

app.put("/ratings/:characterId", requireAuth, (req, res) => {
  service.rate(req.userId, req.params.characterId, req.body?.score);
  res.json({ ok: true });
});

app.post("/feedback/:characterId", requireAuth, (req, res) => {
  service.feedback(req.userId, req.params.characterId, req.body?.value);
  res.json({ ok: true });
});

app.get("/recommendations", requireAuth, (req, res) => {
  const limit = Math.max(1, Math.min(50, Number(req.query.limit) || 20));
  const refresh = req.query.refresh === "true" || req.query.refresh === "1";
  res.json(formatRecommendations(service.recommendations(req.userId, limit, refresh)));
});

app.post("/recommendations/refresh", requireAuth, (req, res) => {
  const limit = Math.max(1, Math.min(50, Number(req.query.limit) || 20));
  res.json(formatRecommendations(service.recommendations(req.userId, limit, true)));
});

app.get("/recommendations/history", requireAuth, (req, res) => {
  const limit = Math.max(1, Math.min(500, Number(req.query.limit) || 100));
  const rows = service.history(req.userId, limit).map(([createdAt, r]) => ({
    created_at: createdAt.toISOString(),
    ...recOut(r, service.getCharacter(r.character_id)),
  }));
  res.json(rows);
});

app.get("/recommendations/:recId/explanation", requireAuth, (req, res) => {
  const data = service.explanation(req.userId, req.params.recId);
  res.json({ ...recOut(data.recommendation, data.character), parts: data.recommendation.parts });
});

app.get("/preferences/profile", requireAuth, (req, res) => {
  res.json(service.profile(req.userId));
});

app.put("/preferences/weights", requireAuth, (req, res) => {
  res.json(service.updateWeights(req.userId, req.body?.weights));
});

app.use(express.static(frontendDir));

app.get("/{*path}", (_req, res) => {
  res.sendFile(path.join(frontendDir, "index.html"));
});

app.use((err, _req, res, _next) => {
  if (err instanceof NotFoundError) {
    return res.status(404).json({ detail: err.message });
  }
  if (err instanceof ValidationError) {
    return res.status(422).json({ detail: err.message });
  }
  console.error(err);
  return res.status(500).json({ detail: "Erreur interne du serveur." });
});

const port = Number(process.env.PORT) || 3000;
app.listen(port, "0.0.0.0", () => {
  console.log(`Waifu Recommendation Engine listening on http://0.0.0.0:${port} (auth=${settings.authMode})`);
});
