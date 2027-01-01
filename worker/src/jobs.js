import { all, body, fail, integer, json, locate, marks, miles, now, text, uid } from "./util.js";
import { claimPhotos } from "./photos.js";

export const MAX_RECIPIENTS = 10;

const SERVICES = [
  "Tree removal", "Trimming / pruning", "Debris removal", "Stump grinding",
  "Storm cleanup", "Emergency", "Lot clearing", "Other",
];
const HAZARDS = ["Near power lines", "Over a house or structure", "Near a fence", "Leaning or cracked", "Dead tree"];
const URGENCY = ["Emergency", "This week", "This month", "Flexible"];
const CONTACT = ["Call", "Text", "Email"];

const choices = (value, allowed) =>
  Array.isArray(value) ? allowed.filter((item) => value.includes(item)) : [];

const choice = (value, allowed, label) =>
  allowed.includes(value) ? value : fail(400, `Choose a valid ${label}`);

export async function createJob(request, env, user) {
  const data = await body(request);
  const services = choices(data.services, SERVICES);
  if (!services.length) fail(400, "Choose at least one type of work");
  const budgetMin = integer(data.budget_min, "Minimum budget", 0, 100000);
  const budgetMax = integer(data.budget_max, "Maximum budget", budgetMin, 100000);
  const zip = text(data.zip, "ZIP", 5, true);
  const fields = [
    text(data.title, "Title", 100, true),
    JSON.stringify(services),
    text(data.description, "Description", 3000, true),
    budgetMin,
    budgetMax,
    data.haul_away ? 1 : 0,
    integer(data.tree_count ?? 1, "Number of trees", 0, 1000),
    text(data.tree_height, "Tree height", 50),
    JSON.stringify(choices(data.hazards, HAZARDS)),
    text(data.access_notes, "Access notes", 500),
    choice(data.urgency, URGENCY, "timeframe"),
    text(data.address, "Street address", 200, true),
    text(data.phone, "Phone", 30, true),
    choice(data.contact_pref, CONTACT, "contact preference"),
  ];
  const drafts = await env.DB.prepare("SELECT COUNT(*) AS n FROM tg_jobs WHERE client_id = ? AND status = 'draft'")
    .bind(user.id).first();
  if (drafts.n >= 20) fail(400, "Delete some drafts first");
  const photos = await claimPhotos(env, user, data.photos, 8);
  const place = await locate(env, zip);
  const id = uid();
  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO tg_jobs (title, services, description, budget_min, budget_max, haul_away, tree_count, tree_height,
         hazards, access_notes, urgency, address, phone, contact_pref, id, client_id, city, zip, lat, lng, created_at)
       VALUES (${marks(Array(21).fill(0))})`,
    ).bind(...fields, id, user.id, place.city, zip, place.lat, place.lng, now()),
    ...photos.map((photo) => env.DB.prepare("UPDATE tg_photos SET job_id = ? WHERE id = ?").bind(id, photo)),
  ]);
  return json({ id }, 201);
}

// Spends one paid post. The check and the update are one statement, so a credit cannot be used twice.
export async function publishJob(env, user, id) {
  const published = await env.DB.prepare(
    `UPDATE tg_jobs SET status = 'open', published_at = ?1
     WHERE id = ?2 AND client_id = ?3 AND status = 'draft' AND (?4 = 1 OR
       (SELECT COALESCE(SUM(credits), 0) FROM tg_payments WHERE email = ?5 AND refunded = 0) >
       (SELECT COUNT(*) FROM tg_jobs WHERE client_id = ?3 AND published_at IS NOT NULL))
     RETURNING id`,
  ).bind(now(), id, user.id, env.FREE_ACCESS === "true" ? 1 : 0, user.email).first();
  if (published) return json({ ok: true });
  const job = await ownJob(env, user, id);
  if (job.status !== "draft") fail(409, "This job is already posted");
  fail(402, "Pay $10 to post this job", "payment_required");
}

async function ownJob(env, user, id) {
  const job = await env.DB.prepare("SELECT * FROM tg_jobs WHERE id = ? AND client_id = ?").bind(id, user.id).first();
  return job || fail(404, "Job not found");
}

export async function closeJob(env, user, id) {
  await ownJob(env, user, id);
  await env.DB.prepare("UPDATE tg_jobs SET status = 'closed' WHERE id = ? AND status != 'draft'").bind(id).run();
  return json({ ok: true });
}

export async function deleteDraft(env, user, id) {
  const job = await ownJob(env, user, id);
  if (job.status !== "draft") fail(409, "Posted jobs can only be closed");
  const photos = await all(env.DB.prepare("SELECT id FROM tg_photos WHERE job_id = ?").bind(id));
  await env.DB.prepare("DELETE FROM tg_jobs WHERE id = ?").bind(id).run();
  if (photos.length) await env.R2.delete(photos.map((p) => `photos/${p.id}`));
  return json({ ok: true });
}

async function present(env, jobs) {
  if (!jobs.length) return [];
  const photos = await all(env.DB.prepare(
    `SELECT id, job_id FROM tg_photos WHERE job_id IN (${marks(jobs)}) ORDER BY created_at`,
  ).bind(...jobs.map((j) => j.id)));
  return jobs.map(({ lat, lng, ...job }) => ({
    ...job,
    services: JSON.parse(job.services),
    hazards: JSON.parse(job.hazards),
    photos: photos.filter((p) => p.job_id === job.id).map((p) => p.id),
  }));
}

export async function myJobs(env, user) {
  const jobs = await all(env.DB.prepare(
    `SELECT j.*, (SELECT COUNT(*) FROM tg_recipients r WHERE r.job_id = j.id) AS seen_by
     FROM tg_jobs j WHERE client_id = ? ORDER BY created_at DESC LIMIT 50`,
  ).bind(user.id));
  const bids = jobs.length
    ? await all(env.DB.prepare(
      `SELECT b.*, u.name, u.company, u.phone, u.email, u.city, u.avatar_id
       FROM tg_bids b JOIN tg_users u ON u.id = b.tree_id
       WHERE b.job_id IN (${marks(jobs)}) ORDER BY b.created_at`,
    ).bind(...jobs.map((j) => j.id)))
    : [];
  return json({
    jobs: (await present(env, jobs)).map((job) => ({ ...job, bids: bids.filter((b) => b.job_id === job.id) })),
  });
}

export async function acceptBid(env, user, bidId) {
  const bid = await env.DB.prepare(
    `SELECT b.* FROM tg_bids b JOIN tg_jobs j ON j.id = b.job_id WHERE b.id = ? AND j.client_id = ?`,
  ).bind(bidId, user.id).first();
  if (!bid) fail(404, "Bid not found");
  const hired = await env.DB.prepare("UPDATE tg_jobs SET status = 'hired' WHERE id = ? AND status = 'open' RETURNING id")
    .bind(bid.job_id).first();
  if (!hired) fail(409, "This job is no longer open");
  await env.DB.prepare("UPDATE tg_bids SET status = CASE WHEN id = ? THEN 'accepted' ELSE 'declined' END WHERE job_id = ?")
    .bind(bidId, bid.job_id).run();
  return json({ ok: true });
}

// Loading the leads page hands this tree guy any nearby open job that still has one of its 10 spots.
async function deliverLeads(env, user) {
  const spread = user.radius_miles / 69;
  const candidates = await all(env.DB.prepare(
    `SELECT id, lat, lng FROM tg_jobs j
     WHERE status = 'open' AND lat BETWEEN ? AND ?
       AND NOT EXISTS (SELECT 1 FROM tg_recipients r WHERE r.job_id = j.id AND r.tree_id = ?)
       AND (SELECT COUNT(*) FROM tg_recipients r WHERE r.job_id = j.id) < ${MAX_RECIPIENTS}
     ORDER BY published_at DESC LIMIT 500`,
  ).bind(user.lat - spread, user.lat + spread, user.id));
  const nearby = candidates.filter((job) => miles(user, job) <= user.radius_miles).slice(0, 25);
  if (!nearby.length) return;
  await env.DB.batch(nearby.map((job) => env.DB.prepare(
    `INSERT INTO tg_recipients (job_id, tree_id, created_at)
     SELECT ?1, ?2, ?3 WHERE (SELECT COUNT(*) FROM tg_recipients WHERE job_id = ?1) < ${MAX_RECIPIENTS}
     ON CONFLICT DO NOTHING`,
  ).bind(job.id, user.id, now())));
}

export async function leads(env, user) {
  await deliverLeads(env, user);
  const jobs = await all(env.DB.prepare(
    `SELECT j.*, u.name AS client_name, u.email AS client_email,
       b.amount AS bid_amount, b.message AS bid_message, b.status AS bid_status
     FROM tg_recipients r
     JOIN tg_jobs j ON j.id = r.job_id
     JOIN tg_users u ON u.id = j.client_id
     LEFT JOIN tg_bids b ON b.job_id = j.id AND b.tree_id = r.tree_id
     WHERE r.tree_id = ? AND (j.status = 'open' OR b.id IS NOT NULL)
     ORDER BY j.published_at DESC LIMIT 50`,
  ).bind(user.id));
  const distances = new Map(jobs.map((job) => [job.id, Math.round(miles(user, job))]));
  return json({
    leads: (await present(env, jobs)).map(({ client_id, ...job }) => ({ ...job, miles: distances.get(job.id) })),
  });
}

export async function placeBid(request, env, user, jobId) {
  const data = await body(request);
  const amount = integer(data.amount, "Bid", 1, 1000000);
  const message = text(data.message, "Message", 1000, true);
  const lead = await env.DB.prepare(
    `SELECT 1 FROM tg_recipients r JOIN tg_jobs j ON j.id = r.job_id
     WHERE r.job_id = ? AND r.tree_id = ? AND j.status = 'open'`,
  ).bind(jobId, user.id).first();
  if (!lead) fail(404, "That lead is not available");
  await env.DB.prepare(
    `INSERT INTO tg_bids (id, job_id, tree_id, amount, message, created_at) VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(job_id, tree_id) DO UPDATE SET amount = excluded.amount, message = excluded.message`,
  ).bind(uid(), jobId, user.id, amount, message, now()).run();
  return json({ ok: true });
}
