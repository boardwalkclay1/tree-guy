import { fail, json, marks, now, uid } from "./util.js";
import { subscribed } from "./billing.js";

const MAX_BYTES = 8 * 1024 * 1024;

function imageType(bytes) {
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return "image/png";
  const tag = (from) => String.fromCharCode(...bytes.slice(from, from + 4));
  if (tag(0) === "RIFF" && tag(8) === "WEBP") return "image/webp";
  return null;
}

export async function upload(request, env, user) {
  if (Number(request.headers.get("Content-Length")) > MAX_BYTES) fail(413, "Photo must be under 8 MB");
  const recent = await env.DB.prepare("SELECT COUNT(*) AS n FROM tg_photos WHERE owner_id = ? AND created_at > ?")
    .bind(user.id, now() - 3600).first();
  if (recent.n >= 60) fail(429, "Too many uploads. Try again later.");
  const bytes = new Uint8Array(await request.arrayBuffer());
  if (bytes.length > MAX_BYTES) fail(413, "Photo must be under 8 MB");
  const type = imageType(bytes);
  if (!type) fail(415, "Upload a JPG, PNG or WebP photo");
  const id = uid();
  await env.R2.put(`photos/${id}`, bytes, { httpMetadata: { contentType: type } });
  await env.DB.prepare("INSERT INTO tg_photos (id, owner_id, content_type, created_at) VALUES (?, ?, ?, ?)")
    .bind(id, user.id, type, now()).run();
  return json({ id }, 201);
}

// Checks that the ids are the user's own unattached uploads before they are used.
export async function claimPhotos(env, user, ids, max) {
  if (ids === undefined) return [];
  if (!Array.isArray(ids) || ids.length > max || ids.some((id) => typeof id !== "string")) {
    fail(400, `Choose up to ${max} photos`);
  }
  if (!ids.length) return [];
  const row = await env.DB.prepare(
    `SELECT COUNT(*) AS n FROM tg_photos WHERE id IN (${marks(ids)}) AND owner_id = ? AND job_id IS NULL AND post_id IS NULL`,
  ).bind(...ids, user.id).first();
  if (row.n !== ids.length) fail(400, "Invalid photo");
  return ids;
}

export async function servePhoto(env, user, id) {
  const photo = await env.DB.prepare("SELECT * FROM tg_photos WHERE id = ?").bind(id).first();
  if (!photo || !(await mayView(env, user, photo))) fail(404, "Photo not found");
  const object = await env.R2.get(`photos/${id}`);
  if (!object) fail(404, "Photo not found");
  return new Response(object.body, {
    headers: {
      "Content-Type": photo.content_type,
      "Cache-Control": "private, max-age=3600",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

async function mayView(env, user, photo) {
  if (photo.owner_id === user.id) return true;
  // Job photos show someone's home: only tree guys who hold that lead.
  if (photo.job_id) {
    return user.role === "tree" && (await subscribed(env, user)) && !!(await env.DB.prepare(
      "SELECT 1 FROM tg_recipients WHERE job_id = ? AND tree_id = ?",
    ).bind(photo.job_id, user.id).first());
  }
  if (photo.post_id) return user.role === "tree" && subscribed(env, user);
  return !!(await env.DB.prepare("SELECT 1 FROM tg_users WHERE avatar_id = ?").bind(photo.id).first());
}
