import { body, fail, integer, json, locate, now, passwordHash, rateLimit, sha256, text, uid } from "./util.js";
import { postCredits, subscribed } from "./billing.js";
import { claimPhotos } from "./photos.js";

const SESSION_SECONDS = 30 * 24 * 3600;

const cookie = (value, maxAge) =>
  `rtg_session=${value}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`;

const tokenFrom = (request) =>
  (request.headers.get("Cookie") || "").match(/(?:^|;\s*)rtg_session=([\w-]+)/)?.[1];

export async function currentUser(request, env) {
  const token = tokenFrom(request);
  if (!token) return null;
  return env.DB.prepare(
    `SELECT u.* FROM tg_sessions s JOIN tg_users u ON u.id = s.user_id
     WHERE s.token_hash = ? AND s.expires_at > ?`,
  ).bind(await sha256(token), now()).first();
}

export async function publicMe(env, user) {
  const { password_hash, password_salt, lat, lng, ...me } = user;
  return user.role === "tree"
    ? { ...me, subscribed: await subscribed(env, user) }
    : { ...me, credits: await postCredits(env, user) };
}

async function startSession(env, user) {
  const token = uid() + uid();
  await env.DB.batch([
    env.DB.prepare("DELETE FROM tg_sessions WHERE expires_at <= ?").bind(now()),
    env.DB.prepare("INSERT INTO tg_sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)")
      .bind(await sha256(token), user.id, now() + SESSION_SECONDS),
  ]);
  return json({ user: await publicMe(env, user) }, 200, { "Set-Cookie": cookie(token, SESSION_SECONDS) });
}

const clientIp = (request) => request.headers.get("CF-Connecting-IP") || "local";

export async function register(request, env) {
  await rateLimit(env, `register:${clientIp(request)}`, 10, 3600);
  const data = await body(request);
  const email = text(data.email, "Email", 200, true).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail(400, "Enter a valid email");
  const password = String(data.password ?? "");
  if (password.length < 10 || password.length > 200) fail(400, "Password must be at least 10 characters");
  if (!["tree", "client"].includes(data.role)) fail(400, "Choose client or tree guy");
  const name = text(data.name, "Name", 80, true);
  const zip = text(data.zip, "ZIP", 5, true);
  const place = await locate(env, zip);
  const salt = uid();
  const user = await env.DB.prepare(
    `INSERT INTO tg_users (id, role, email, password_salt, password_hash, name, zip, city, lat, lng, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(email) DO NOTHING RETURNING *`,
  ).bind(uid(), data.role, email, salt, await passwordHash(password, salt), name, zip, place.city, place.lat, place.lng, now()).first();
  if (!user) fail(409, "That email already has an account");
  return startSession(env, user);
}

export async function login(request, env) {
  const data = await body(request);
  const email = String(data.email ?? "").trim().toLowerCase().slice(0, 200);
  await rateLimit(env, `login:${clientIp(request)}:${email}`, 10, 900);
  const user = await env.DB.prepare("SELECT * FROM tg_users WHERE email = ?").bind(email).first();
  const hash = await passwordHash(String(data.password ?? "").slice(0, 200), user?.password_salt || "none");
  if (!user || hash !== user.password_hash) fail(401, "Invalid email or password");
  return startSession(env, user);
}

export async function logout(request, env) {
  const token = tokenFrom(request);
  if (token) await env.DB.prepare("DELETE FROM tg_sessions WHERE token_hash = ?").bind(await sha256(token)).run();
  return json({ ok: true }, 200, { "Set-Cookie": cookie("", 0) });
}

export async function updateProfile(request, env, user) {
  const data = await body(request);
  const zip = text(data.zip, "ZIP", 5, true);
  const place = zip === user.zip ? user : await locate(env, zip);
  let avatar = user.avatar_id;
  if (data.avatar_id && data.avatar_id !== avatar) {
    await claimPhotos(env, user, [data.avatar_id], 1);
    avatar = data.avatar_id;
  }
  const updated = await env.DB.prepare(
    `UPDATE tg_users SET name = ?, company = ?, bio = ?, phone = ?, zip = ?, city = ?, lat = ?, lng = ?,
       radius_miles = ?, avatar_id = ? WHERE id = ? RETURNING *`,
  ).bind(
    text(data.name, "Name", 80, true),
    text(data.company, "Company", 100),
    text(data.bio, "Bio", 1000),
    text(data.phone, "Phone", 30),
    zip, place.city, place.lat, place.lng,
    integer(data.radius_miles ?? user.radius_miles, "Radius", 1, 200),
    avatar, user.id,
  ).first();
  return json({ user: await publicMe(env, updated) });
}
