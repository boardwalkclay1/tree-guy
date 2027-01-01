import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import worker from "../src/index.js";

// Minimal D1 stand-in over node:sqlite.
function d1() {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON");
  db.exec(readFileSync(new URL("../migrations/0001_init.sql", import.meta.url), "utf8"));
  const statement = (sql, args = []) => ({
    bind: (...next) => statement(sql, next),
    first: async () => db.prepare(sql).get(...args) ?? null,
    all: async () => ({ results: db.prepare(sql).all(...args) }),
    run: async () => db.prepare(sql).run(...args),
  });
  return { prepare: (sql) => statement(sql), batch: (list) => Promise.all(list.map((s) => s.run())) };
}

function r2() {
  const store = new Map();
  return {
    put: async (key, value) => store.set(key, value),
    get: async (key) => (store.has(key) ? { body: store.get(key) } : null),
    delete: async (keys) => [].concat(keys).forEach((key) => store.delete(key)),
  };
}

globalThis.fetch = async () =>
  Response.json({ places: [{ latitude: "33.75", longitude: "-84.39", "place name": "Atlanta", "state abbreviation": "GA" }] });

const setup = (vars = {}) => ({
  DB: d1(), R2: r2(), FREE_ACCESS: "false", PAYHIP_API_KEY: "key", PAYHIP_POST_KEY: "POST1", PAYHIP_SUB_KEY: "SUB1", ...vars,
});

async function call(env, method, path, { cookie, json, raw, origin, ip } = {}) {
  const headers = {};
  if (cookie) headers.Cookie = cookie;
  if (origin) headers.Origin = origin;
  if (ip) headers["CF-Connecting-IP"] = ip;
  const res = await worker.fetch(new Request(`https://rtg.test/api${path}`, {
    method, headers, body: json ? JSON.stringify(json) : raw,
  }), env);
  const data = res.headers.get("Content-Type")?.includes("json") ? await res.json() : null;
  return { status: res.status, data, cookie: res.headers.get("Set-Cookie")?.split(";")[0] };
}

async function account(env, role, email) {
  const res = await call(env, "POST", "/register", {
    ip: email, json: { role, email, password: "long-password", name: email, zip: "30303" },
  });
  assert.equal(res.status, 200);
  return res.cookie;
}

const hook = (env, event, key = "key") =>
  call(env, "POST", "/payhip/webhook", { json: { ...event, signature: createHash("sha256").update(key).digest("hex") } });
const subscribe = (env, email, type = "subscription.created") =>
  hook(env, { type, subscription_id: `sub-${email}`, customer_email: email, product_link: "SUB1" });
const sale = (id, type = "paid") => ({
  type, id, email: "Client@x.com", price: 1000, amount_refunded: 1000, items: [{ product_key: "POST1", quantity: "1" }],
});

const job = {
  title: "Oak down", services: ["Tree removal"], description: "Fell on the fence", budget_min: 100, budget_max: 900,
  haul_away: true, tree_count: 1, urgency: "This week", address: "1 Main St", zip: "30303", phone: "555", contact_pref: "Call",
};

test("a job needs a paid $10 post, and one payment buys exactly one", async () => {
  const env = setup();
  const client = await account(env, "client", "client@x.com");
  const create = async () => (await call(env, "POST", "/jobs", { cookie: client, json: job })).data.id;
  const [first, second] = [await create(), await create()];
  const publish = async (id) => (await call(env, "POST", `/jobs/${id}/publish`, { cookie: client })).status;

  assert.equal(await publish(first), 402);
  assert.equal((await hook(env, sale("s1"), "wrong")).status, 401);
  await hook(env, sale("s1"));
  await hook(env, sale("s1")); // Payhip retry
  assert.equal(await publish(first), 200);
  assert.equal(await publish(second), 402);

  await hook(env, sale("s2", "refunded")); // refund delivered before its sale
  await hook(env, sale("s2"));
  assert.equal(await publish(second), 402);
});

test("membership follows the Payhip subscription and cannot be replayed back", async () => {
  const env = setup();
  const tree = await account(env, "tree", "tree@x.com");
  const leads = async () => (await call(env, "GET", "/leads", { cookie: tree })).status;
  assert.equal(await leads(), 402);
  await subscribe(env, "tree@x.com");
  assert.equal(await leads(), 200);
  await subscribe(env, "tree@x.com", "subscription.deleted");
  await subscribe(env, "tree@x.com");
  assert.equal(await leads(), 402);
});

test("each job reaches at most 10 tree guys, who alone can see its photos and bid", async () => {
  const env = setup({ FREE_ACCESS: "true" });
  const client = await account(env, "client", "client@x.com");
  const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2]);
  const photo = (await call(env, "POST", "/photos", { cookie: client, raw: jpeg })).data.id;
  const id = (await call(env, "POST", "/jobs", { cookie: client, json: { ...job, photos: [photo] } })).data.id;
  await call(env, "POST", `/jobs/${id}/publish`, { cookie: client });

  const trees = [];
  const seen = [];
  for (let i = 0; i < 11; i++) {
    trees.push(await account(env, "tree", `t${i}@x.com`));
    seen.push((await call(env, "GET", "/leads", { cookie: trees[i] })).data.leads.length);
  }
  assert.deepEqual(seen, [...Array(10).fill(1), 0]);

  const bid = { amount: 500, message: "I can do it" };
  assert.equal((await call(env, "POST", `/leads/${id}/bid`, { cookie: trees[10], json: bid })).status, 404);
  assert.equal((await call(env, "GET", `/photos/${photo}`, { cookie: trees[10] })).status, 404);
  assert.equal((await call(env, "GET", `/photos/${photo}`, { cookie: trees[0] })).status, 200);
  assert.equal((await call(env, "POST", `/leads/${id}/bid`, { cookie: trees[0], json: bid })).status, 200);

  const mine = (await call(env, "GET", "/jobs", { cookie: client })).data.jobs[0];
  assert.equal(mine.seen_by, 10);
  assert.equal((await call(env, "POST", `/bids/${mine.bids[0].id}/accept`, { cookie: client })).status, 200);
});

test("tree guys can friend, post, like and comment; clients and other sites cannot", async () => {
  const env = setup({ FREE_ACCESS: "true" });
  const [a, b] = [await account(env, "tree", "a@x.com"), await account(env, "tree", "b@x.com")];
  const client = await account(env, "client", "c@x.com");
  const userId = async (cookie) => (await call(env, "GET", "/me", { cookie })).data.user.id;
  const [aId, bId] = [await userId(a), await userId(b)];

  await call(env, "PUT", `/friends/${bId}`, { cookie: a });
  await call(env, "PUT", `/friends/${bId}`, { cookie: a }); // asking twice must not self-accept
  const state = async () => (await call(env, "GET", `/people/${aId}`, { cookie: b })).data.person.friendship;
  assert.equal(await state(), "received");
  await call(env, "PUT", `/friends/${aId}`, { cookie: b });
  assert.equal(await state(), "friends");

  const post = (await call(env, "POST", "/posts", { cookie: a, json: { body: "Big climb today" } })).data.id;
  await call(env, "PUT", `/posts/${post}/like`, { cookie: b });
  await call(env, "PUT", `/posts/${post}/like`, { cookie: b });
  await call(env, "POST", `/posts/${post}/comments`, { cookie: b, json: { body: "Nice" } });
  const [seen] = (await call(env, "GET", "/posts?friends=1", { cookie: b })).data.posts;
  assert.deepEqual([seen.likes, seen.liked, seen.comments[0].body], [1, 1, "Nice"]);

  assert.equal((await call(env, "DELETE", `/posts/${post}`, { cookie: b })).status, 403);
  assert.equal((await call(env, "GET", "/posts", { cookie: client })).status, 403);
  assert.equal((await call(env, "POST", "/posts", { cookie: a, json: { body: "x" }, origin: "https://evil.test" })).status, 403);
});
