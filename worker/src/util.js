export class HttpError extends Error {
  constructor(status, message, code) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export const fail = (status, message, code) => {
  throw new HttpError(status, message, code);
};

export const json = (data, status = 200, headers = {}) =>
  Response.json(data, { status, headers: { "Cache-Control": "no-store", ...headers } });

export const now = () => Math.floor(Date.now() / 1000);
export const uid = () => crypto.randomUUID();

const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");

export const sha256 = async (text) =>
  hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));

export async function passwordHash(password, salt) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveBits"]);
  return hex(await crypto.subtle.deriveBits(
    // 100,000 is the most Workers allows.
    { name: "PBKDF2", hash: "SHA-256", salt: new TextEncoder().encode(salt), iterations: 100_000 },
    key,
    256,
  ));
}

export async function body(request) {
  const data = await request.json().catch(() => null);
  if (!data || typeof data !== "object" || Array.isArray(data)) fail(400, "Invalid request body");
  return data;
}

export function text(value, label, max, required = false) {
  const result = String(value ?? "").trim();
  if (required && !result) fail(400, `${label} is required`);
  if (result.length > max) fail(400, `${label} is too long`);
  return result;
}

export function integer(value, label, min, max) {
  const result = Number(value);
  if (!Number.isInteger(result) || result < min || result > max) {
    fail(400, `${label} must be a whole number from ${min} to ${max}`);
  }
  return result;
}

export async function rateLimit(env, key, limit, seconds) {
  const t = now();
  const row = await env.DB.prepare(
    `INSERT INTO tg_rate_limits (key, count, reset_at) VALUES (?1, 1, ?2)
     ON CONFLICT(key) DO UPDATE SET
       count = CASE WHEN reset_at <= ?3 THEN 1 ELSE count + 1 END,
       reset_at = CASE WHEN reset_at <= ?3 THEN ?2 ELSE reset_at END
     RETURNING count`,
  ).bind(key, t + seconds, t).first();
  if (row.count > limit) fail(429, "Too many attempts. Try again later.");
}

export async function locate(env, zip) {
  if (!/^\d{5}$/.test(zip)) fail(400, "Enter a 5 digit US ZIP code");
  const res = await fetch(`https://api.zippopotam.us/us/${zip}`);
  if (res.status === 404) fail(400, "Unknown ZIP code");
  if (!res.ok) fail(503, "ZIP lookup is unavailable. Try again shortly.");
  const place = (await res.json()).places?.[0];
  if (!place) fail(400, "Unknown ZIP code");
  return {
    lat: Number(place.latitude),
    lng: Number(place.longitude),
    city: `${place["place name"]}, ${place["state abbreviation"]}`,
  };
}

export function miles(a, b) {
  const rad = Math.PI / 180;
  const h = Math.sin(((b.lat - a.lat) * rad) / 2) ** 2 +
    Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(((b.lng - a.lng) * rad) / 2) ** 2;
  return 7918 * Math.asin(Math.sqrt(h));
}

export const all = async (statement) => (await statement.all()).results;
export const marks = (list) => list.map(() => "?").join(",");
