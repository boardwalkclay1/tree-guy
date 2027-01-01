import { all, body, fail, json, marks, now, text, uid } from "./util.js";
import { claimPhotos } from "./photos.js";

const PERSON = "u.id, u.name, u.company, u.bio, u.city, u.avatar_id";
const pair = (a, b) => (a < b ? [a, b] : [b, a]);

export async function feed(env, user, url) {
  const before = Number(url.searchParams.get("before")) || Number.MAX_SAFE_INTEGER;
  const author = url.searchParams.get("author");
  const friendsOnly = url.searchParams.get("friends") === "1";
  const posts = await all(env.DB.prepare(
    `SELECT p.id, p.body, p.created_at, p.author_id, u.name, u.company, u.avatar_id,
       (SELECT COUNT(*) FROM tg_likes l WHERE l.post_id = p.id) AS likes,
       EXISTS (SELECT 1 FROM tg_likes l WHERE l.post_id = p.id AND l.user_id = ?1) AS liked
     FROM tg_posts p JOIN tg_users u ON u.id = p.author_id
     WHERE p.created_at < ?2 AND (?3 IS NULL OR p.author_id = ?3)
       AND (?4 = 0 OR p.author_id = ?1 OR EXISTS (
         SELECT 1 FROM tg_friends f WHERE f.status = 'accepted'
           AND ((f.user_a = ?1 AND f.user_b = p.author_id) OR (f.user_b = ?1 AND f.user_a = p.author_id))))
     ORDER BY p.created_at DESC LIMIT 20`,
  ).bind(user.id, before, author, friendsOnly ? 1 : 0));
  if (!posts.length) return json({ posts: [] });

  const ids = posts.map((p) => p.id);
  const photos = await all(env.DB.prepare(`SELECT id, post_id FROM tg_photos WHERE post_id IN (${marks(ids)})`).bind(...ids));
  const comments = await all(env.DB.prepare(
    `SELECT c.id, c.post_id, c.author_id, c.body, c.created_at, u.name
     FROM tg_comments c JOIN tg_users u ON u.id = c.author_id
     WHERE c.post_id IN (${marks(ids)}) ORDER BY c.created_at`,
  ).bind(...ids));
  return json({
    posts: posts.map((post) => ({
      ...post,
      photos: photos.filter((p) => p.post_id === post.id).map((p) => p.id),
      comments: comments.filter((c) => c.post_id === post.id),
    })),
  });
}

export async function createPost(request, env, user) {
  const data = await body(request);
  const content = text(data.body, "Post", 3000);
  const photos = await claimPhotos(env, user, data.photos, 6);
  if (!content && !photos.length) fail(400, "Write something or add a photo");
  const id = uid();
  await env.DB.batch([
    env.DB.prepare("INSERT INTO tg_posts (id, author_id, body, created_at) VALUES (?, ?, ?, ?)")
      .bind(id, user.id, content, now()),
    ...photos.map((photo) => env.DB.prepare("UPDATE tg_photos SET post_id = ? WHERE id = ?").bind(id, photo)),
  ]);
  return json({ id }, 201);
}

async function requirePost(env, id) {
  const post = await env.DB.prepare("SELECT * FROM tg_posts WHERE id = ?").bind(id).first();
  return post || fail(404, "Post not found");
}

export async function deletePost(env, user, id) {
  const post = await requirePost(env, id);
  if (post.author_id !== user.id) fail(403, "You can only delete your own posts");
  const photos = await all(env.DB.prepare("SELECT id FROM tg_photos WHERE post_id = ?").bind(id));
  await env.DB.prepare("DELETE FROM tg_posts WHERE id = ?").bind(id).run();
  if (photos.length) await env.R2.delete(photos.map((p) => `photos/${p.id}`));
  return json({ ok: true });
}

export async function setLike(env, user, id, liked) {
  await requirePost(env, id);
  const sql = liked
    ? "INSERT INTO tg_likes (post_id, user_id) VALUES (?, ?) ON CONFLICT DO NOTHING"
    : "DELETE FROM tg_likes WHERE post_id = ? AND user_id = ?";
  await env.DB.prepare(sql).bind(id, user.id).run();
  return json({ ok: true });
}

export async function addComment(request, env, user, id) {
  const content = text((await body(request)).body, "Comment", 1000, true);
  await requirePost(env, id);
  await env.DB.prepare("INSERT INTO tg_comments (id, post_id, author_id, body, created_at) VALUES (?, ?, ?, ?, ?)")
    .bind(uid(), id, user.id, content, now()).run();
  return json({ ok: true }, 201);
}

// Comment authors can delete their comment; post authors can moderate their own post.
export async function deleteComment(env, user, id) {
  const done = await env.DB.prepare(
    `DELETE FROM tg_comments WHERE id = ?1 AND (author_id = ?2 OR
       post_id IN (SELECT id FROM tg_posts WHERE author_id = ?2)) RETURNING id`,
  ).bind(id, user.id).first();
  if (!done) fail(404, "Comment not found");
  return json({ ok: true });
}

const FRIEND_STATE = `
  CASE WHEN f.status IS NULL THEN 'none'
       WHEN f.status = 'accepted' THEN 'friends'
       WHEN f.requested_by = ?1 THEN 'sent'
       ELSE 'received' END AS friendship`;
const FRIEND_JOIN = `LEFT JOIN tg_friends f
  ON (f.user_a = ?1 AND f.user_b = u.id) OR (f.user_b = ?1 AND f.user_a = u.id)`;

export async function people(env, user, url) {
  const q = `%${(url.searchParams.get("q") || "").slice(0, 40).replace(/[\\%_]/g, "\\$&")}%`;
  const list = await all(env.DB.prepare(
    `SELECT ${PERSON}, ${FRIEND_STATE} FROM tg_users u ${FRIEND_JOIN}
     WHERE u.role = 'tree' AND u.id != ?1 AND (u.name LIKE ?2 ESCAPE '\\' OR u.company LIKE ?2 ESCAPE '\\' OR u.city LIKE ?2 ESCAPE '\\')
     ORDER BY (f.status IS NULL), u.name LIMIT 50`,
  ).bind(user.id, q));
  return json({ people: list });
}

export async function person(env, user, id) {
  const found = await env.DB.prepare(
    `SELECT ${PERSON}, ${FRIEND_STATE} FROM tg_users u ${FRIEND_JOIN} WHERE u.id = ?2 AND u.role = 'tree'`,
  ).bind(user.id, id).first();
  return found ? json({ person: found }) : fail(404, "Profile not found");
}

// Sends a request, or accepts the one the other person already sent.
export async function addFriend(env, user, id) {
  if (id === user.id) fail(400, "That is you");
  const other = await env.DB.prepare("SELECT 1 FROM tg_users WHERE id = ? AND role = 'tree'").bind(id).first();
  if (!other) fail(404, "Profile not found");
  await env.DB.prepare(
    `INSERT INTO tg_friends (user_a, user_b, requested_by, status) VALUES (?, ?, ?, 'pending')
     ON CONFLICT(user_a, user_b) DO UPDATE SET status = 'accepted' WHERE requested_by != excluded.requested_by`,
  ).bind(...pair(user.id, id), user.id).run();
  return json({ ok: true });
}

export async function removeFriend(env, user, id) {
  await env.DB.prepare("DELETE FROM tg_friends WHERE user_a = ? AND user_b = ?").bind(...pair(user.id, id)).run();
  return json({ ok: true });
}
