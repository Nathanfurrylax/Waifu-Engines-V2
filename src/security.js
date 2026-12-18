import crypto from "node:crypto";
import { createRemoteJWKSet, jwtVerify } from "jose";

export class AuthError extends Error {
  constructor(message) {
    super(message);
    this.name = "AuthError";
  }
}

const SAFE_ID_RE = /^[A-Za-z0-9_.:\-]{1,64}$/;
const NAMESPACE_URL_BYTES = Buffer.from("6ba7b8119dad11d180b400c04fd430c8", "hex");

export function uuidv5Url(name) {
  const hash = crypto
    .createHash("sha1")
    .update(NAMESPACE_URL_BYTES)
    .update(Buffer.from(name, "utf8"))
    .digest();
  const bytes = Buffer.from(hash.subarray(0, 16));
  bytes[6] = (bytes[6] & 0x0f) | 0x50;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = bytes.toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export function cleanIdentifier(value, what = "identifiant") {
  if (!value || !SAFE_ID_RE.test(value)) {
    throw new AuthError(`${what} invalide.`);
  }
  return value;
}

export function devUserId(name) {
  return uuidv5Url(`dev:${cleanIdentifier(name, "X-Dev-User")}`);
}

export function verifyBotKey(provided, expected) {
  if (!expected || !provided) return false;
  const a = Buffer.from(provided, "utf8");
  const b = Buffer.from(expected, "utf8");
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

const jwksCache = new Map();

export async function verifySupabaseJwt(token, secret = "", jwksUrl = "", audience = "authenticated") {
  try {
    let payload;
    if (jwksUrl) {
      let jwks = jwksCache.get(jwksUrl);
      if (!jwks) {
        jwks = createRemoteJWKSet(new URL(jwksUrl));
        jwksCache.set(jwksUrl, jwks);
      }
      ({ payload } = await jwtVerify(token, jwks, { audience, algorithms: ["ES256", "RS256"] }));
    } else if (secret) {
      const key = new TextEncoder().encode(secret);
      ({ payload } = await jwtVerify(token, key, { audience, algorithms: ["HS256"] }));
    } else {
      throw new AuthError("Aucune clé de vérification configurée.");
    }
    if (!payload.exp || !payload.sub) {
      throw new AuthError("Jeton sans identifiant utilisateur.");
    }
    return String(payload.sub);
  } catch (err) {
    if (err instanceof AuthError) throw err;
    throw new AuthError("Jeton invalide ou expiré.");
  }
}
