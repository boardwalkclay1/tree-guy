import { body, fail, json, now, sha256 } from "./util.js";

const free = (env) => env.FREE_ACCESS === "true";

export async function subscribed(env, user) {
  if (free(env)) return true;
  return !!(await env.DB.prepare(
    "SELECT 1 FROM tg_subscriptions WHERE email = ? AND status = 'active' LIMIT 1",
  ).bind(user.email).first());
}

export async function postCredits(env, user) {
  const row = await env.DB.prepare(
    `SELECT (SELECT COALESCE(SUM(credits), 0) FROM tg_payments WHERE email = ?1 AND refunded = 0)
          - (SELECT COUNT(*) FROM tg_jobs WHERE client_id = ?2 AND published_at IS NOT NULL) AS credits`,
  ).bind(user.email, user.id).first();
  return Math.max(0, row.credits);
}

export function billingLinks(env) {
  const link = (key) => (key ? `https://payhip.com/b/${encodeURIComponent(key)}` : null);
  return json({ post: link(env.PAYHIP_POST_KEY), subscription: link(env.PAYHIP_SUB_KEY), free: free(env) });
}

// Payhip signs every webhook with the SHA-256 of the account API key.
export async function webhook(request, env) {
  if (!env.PAYHIP_API_KEY) fail(503, "Payments are not configured");
  const event = await body(request);
  if (event.signature !== (await sha256(env.PAYHIP_API_KEY))) fail(401, "Bad signature");

  if (event.type === "paid" || event.type === "refunded") {
    const quantity = (Array.isArray(event.items) ? event.items : [])
      .filter((item) => env.PAYHIP_POST_KEY && item.product_key === env.PAYHIP_POST_KEY)
      .reduce((sum, item) => sum + (Number.parseInt(item.quantity, 10) || 1), 0);
    const partial = event.type === "refunded" && Number(event.amount_refunded) < Number(event.price);
    if (quantity && event.id && event.email && !partial) {
      // A refund is remembered even if it arrives before the sale, and retries are harmless.
      await env.DB.prepare(
        `INSERT INTO tg_payments (sale_id, email, credits, refunded, created_at) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(sale_id) DO UPDATE SET refunded = MAX(refunded, excluded.refunded)`,
      ).bind(String(event.id), String(event.email).toLowerCase(), quantity, event.type === "refunded" ? 1 : 0, now()).run();
    }
  }

  if (event.type === "subscription.created" || event.type === "subscription.deleted") {
    if (env.PAYHIP_SUB_KEY && event.product_link === env.PAYHIP_SUB_KEY && event.subscription_id && event.customer_email) {
      // "canceled" is final: a late or replayed "created" cannot reactivate it.
      await env.DB.prepare(
        `INSERT INTO tg_subscriptions (subscription_id, email, status, updated_at) VALUES (?, ?, ?, ?)
         ON CONFLICT(subscription_id) DO UPDATE SET status = 'canceled', updated_at = excluded.updated_at
         WHERE excluded.status = 'canceled'`,
      ).bind(
        String(event.subscription_id),
        String(event.customer_email).toLowerCase(),
        event.type === "subscription.created" ? "active" : "canceled",
        now(),
      ).run();
    }
  }
  return json({ ok: true });
}
