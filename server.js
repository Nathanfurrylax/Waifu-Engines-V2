import crypto from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";
import cookieParser from "cookie-parser";
import express from "express";
import { createTrait } from "./src/engine/models.js";
import { RecommendationEngine } from "./src/engine/index.js";
import { InMemoryRepository } from "./src/repository.js";
import {
  SESSION_COOKIE_NAME,
  STATE_COOKIE_NAME,
  consumeOAuthState,
  createOAuthState,
  deleteOAuthSession,
  getExpectedOrigin,
  getOAuthSession,
  getRedirectUri,
  isAllowedRequestOrigin,
  isDiscordOAuthConfigured,
  renderOAuthCallbackHtml,
  saveOAuthSession,
} from "./src/oauthHelpers.js";
import {
  AuthError,
  cleanIdentifier,
  devUserId,
  verifyBotKey,
  verifySupabaseJwt,
} from "./src/security.js";
import { sampleCharacters } from "./src/seedData.js";
import { JikanError, fetchJikanCharacterById, searchJikanCharacters } from "./src/jikan.js";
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

const DISCORD_AUTHORIZE_URL = "https://discord.com/oauth2/authorize";
const DISCORD_TOKEN_URL = "https://discord.com/api/oauth2/token";
const DISCORD_ME_URL = "https://discord.com/api/users/@me";
const DISCORD_SCOPE = "identify";

const BASE_COOKIE_OPTIONS = {
  httpOnly: true,
  secure: true,
  sameSite: "none",
  path: "/",
};

const STATE_COOKIE_OPTIONS = {
  httpOnly: true,
  secure: true,
  sameSite: "none",
  path: "/auth/callback",
};

async function resolveUserId(req) {
  const xBotKey = req.header("x-bot-key");
  const xDiscordId = req.header("x-discord-id");
  const xDevUser = req.header("x-dev-user");
  const authorization = req.header("authorization");

  if (xBotKey !== undefined) {
    if (!verifyBotKey(xBotKey, settings.botApiKey)) {
      throw new AuthError("Clé bot invalide.");
    }
    req.authMethod = "bot";
    return repo.resolveDiscordUser(cleanIdentifier(xDiscordId, "X-Discord-Id"));
  }

  const session = getOAuthSession(req.cookies?.[SESSION_COOKIE_NAME]);
  if (session) {
    req.authMethod = "cookie";
    return session.userId;
  }

  if (settings.authMode === "dev") {
    if (!xDevUser) {
      throw new AuthError("En-tête X-Dev-User requis (mode dev).");
    }
    req.authMethod = "dev";
    return devUserId(xDevUser);
  }
  if (!authorization || !authorization.toLowerCase().startsWith("bearer ")) {
    throw new AuthError("Authentification requise.");
  }
  req.authMethod = "jwt";
  return verifySupabaseJwt(
    authorization.slice(7).trim(),
    settings.supabaseJwtSecret,
    settings.supabaseJwksUrl
  );
}

function requireAuth(req, res, next) {
  resolveUserId(req)
    .then((userId) => {
      if (
        req.authMethod === "cookie" &&
        ["POST", "PUT", "PATCH", "DELETE"].includes(req.method) &&
        !isAllowedRequestOrigin(req.header("origin"))
      ) {
        return res.status(403).json({ detail: "Origine non autorisée." });
      }
      req.userId = userId;
      return next();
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
app.set("trust proxy", 1);
app.use(express.json({ limit: "1mb" }));
app.use(cookieParser());

app.use((req, res, next) => {
  const origin = req.header("origin");
  const expectedOrigin = getExpectedOrigin();
  if (origin && (origin === expectedOrigin || settings.corsOrigins.includes(origin))) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Access-Control-Allow-Credentials", "true");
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
    discord_oauth_enabled: isDiscordOAuthConfigured(),
    callback_url: getRedirectUri("/auth/callback"),
  });
});

app.get("/api/auth/url", (_req, res) => {
  const clientId = process.env["DISCORD_CLIENT_ID"];
  const clientSecret = process.env["DISCORD_CLIENT_SECRET"];
  if (!clientId || !clientSecret) {
    return res.status(500).json({
      detail: "DISCORD_CLIENT_ID et DISCORD_CLIENT_SECRET ne sont pas configurés dans Settings > Secrets.",
    });
  }
  const { state, nonce } = createOAuthState();
  res.cookie(STATE_COOKIE_NAME, nonce, {
    ...STATE_COOKIE_OPTIONS,
    maxAge: 10 * 60 * 1000,
  });

  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: getRedirectUri("/auth/callback"),
    response_type: "code",
    scope: DISCORD_SCOPE,
    state,
  });
  return res.json({ url: `${DISCORD_AUTHORIZE_URL}?${params.toString()}` });
});

app.get(["/auth/callback", "/auth/callback/"], async (req, res) => {
  const error = typeof req.query["error"] === "string" ? req.query["error"] : undefined;
  const code = typeof req.query["code"] === "string" ? req.query["code"] : undefined;
  const state = typeof req.query["state"] === "string" ? req.query["state"] : undefined;
  const stateNonce = req.cookies?.[STATE_COOKIE_NAME];

  res.clearCookie(STATE_COOKIE_NAME, STATE_COOKIE_OPTIONS);

  if (error || !code || !consumeOAuthState(state, stateNonce)) {
    return res
      .status(400)
      .type("html")
      .send(renderOAuthCallbackHtml(false, error || "État OAuth invalide ou expiré"));
  }

  try {
    const tokenResp = await fetch(DISCORD_TOKEN_URL, {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: new URLSearchParams({
        grant_type: "authorization_code",
        client_id: process.env["DISCORD_CLIENT_ID"] || "",
        client_secret: process.env["DISCORD_CLIENT_SECRET"] || "",
        code,
        redirect_uri: getRedirectUri("/auth/callback"),
      }),
      signal: AbortSignal.timeout(10000),
    });

    const tokenData = await tokenResp.json().catch(() => ({}));
    if (!tokenResp.ok || !tokenData.access_token) {
      throw new Error(tokenData.error_description || tokenData.error || "Échec de l’échange du code OAuth");
    }

    const meResp = await fetch(DISCORD_ME_URL, {
      headers: {
        Authorization: `Bearer ${tokenData.access_token}`,
        Accept: "application/json",
      },
      signal: AbortSignal.timeout(10000),
    });

    const meData = await meResp.json().catch(() => ({}));
    if (!meResp.ok || !meData.id) {
      throw new Error("Impossible de récupérer le profil Discord");
    }

    const discordId = String(meData.id);
    const displayName = String(meData.global_name || meData.username || "Utilisateur Discord");
    const avatarUrl = meData.avatar
      ? `https://cdn.discordapp.com/avatars/${encodeURIComponent(discordId)}/${encodeURIComponent(String(meData.avatar))}.png`
      : null;

    const userId = repo.resolveDiscordUser(discordId);
    const sessionId = crypto.randomBytes(32).toString("hex");
    saveOAuthSession(sessionId, {
      userId,
      accessToken: tokenData.access_token,
      user: {
        id: discordId,
        username: String(meData.username || displayName),
        name: displayName,
        avatar_url: avatarUrl,
      },
    });

    res.cookie(SESSION_COOKIE_NAME, sessionId, {
      ...BASE_COOKIE_OPTIONS,
      maxAge: 7 * 24 * 60 * 60 * 1000,
    });
    return res.type("html").send(renderOAuthCallbackHtml(true));
  } catch (err) {
    console.error("Discord OAuth callback error:", err instanceof Error ? err.message : err);
    return res
      .status(500)
      .type("html")
      .send(renderOAuthCallbackHtml(false, "Échec de l’authentification Discord"));
  }
});

app.get("/api/auth/status", (req, res) => {
  const sid = req.cookies?.[SESSION_COOKIE_NAME];
  const session = getOAuthSession(sid);
  res.json({
    connected: Boolean(session),
    configured: isDiscordOAuthConfigured(),
    user: session ? session.user : null,
    callback_url: getRedirectUri("/auth/callback"),
  });
});

app.post("/api/auth/logout", (req, res) => {
  if (!isAllowedRequestOrigin(req.header("origin"))) {
    return res.status(403).json({ detail: "Origine non autorisée." });
  }
  const sid = req.cookies?.[SESSION_COOKIE_NAME];
  deleteOAuthSession(sid);
  res.clearCookie(SESSION_COOKIE_NAME, BASE_COOKIE_OPTIONS);
  return res.json({ ok: true });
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

app.get("/jikan/characters", requireAuth, async (req, res, next) => {
  try {
    const q = typeof req.query.q === "string" ? req.query.q.slice(0, 100) : "";
    const limit = Math.max(1, Math.min(24, Number(req.query.limit) || 12));
    const items = await searchJikanCharacters(q, limit);
    const enriched = items.map((item) => {
      const existing = repo.findByExternalId("myanimelist", String(item.mal_id));
      return {
        ...item,
        imported: Boolean(existing),
        local_id: existing ? existing.id : null,
      };
    });
    res.json(enriched);
  } catch (err) {
    next(err);
  }
});

app.post("/characters/import/jikan", requireAuth, async (req, res, next) => {
  try {
    const { mal_id, q, limit = 12, characters } = req.body || {};
    let targets = [];
    if (Array.isArray(characters) && characters.length) {
      targets = characters.slice(0, 25);
    } else if (mal_id !== undefined && mal_id !== null) {
      targets = [await fetchJikanCharacterById(mal_id)];
    } else if (typeof q === "string") {
      targets = await searchJikanCharacters(q, limit);
    } else {
      throw new ValidationError("Fournis mal_id, q ou characters.");
    }

    const imported = [];
    let skipped = 0;
    for (const item of targets) {
      const extId = String(item.mal_id || "");
      if (!item.name || !extId) continue;
      if (repo.findByExternalId("myanimelist", extId)) {
        skipped += 1;
        continue;
      }
      const imageUrl = item.image_url && /^https?:\/\//.test(item.image_url) ? item.image_url : null;
      const created = service.createCharacter(
        item.name.slice(0, 120),
        String(item.description || "").slice(0, 4000),
        null,
        imageUrl,
        "myanimelist",
        extId
      );
      imported.push(charOut(created, true));
    }
    res.status(201).json({ imported, skipped, total: imported.length });
  } catch (err) {
    next(err);
  }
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
  if (err instanceof JikanError) {
    return res.status(err.status).json({ detail: err.message });
  }
  console.error(err);
  return res.status(500).json({ detail: "Erreur interne du serveur." });
});

const port = Number(process.env.PORT) || 3000;
app.listen(port, "0.0.0.0", () => {
  console.log(`Waifu Recommendation Engine listening on http://0.0.0.0:${port} (auth=${settings.authMode})`);
});
