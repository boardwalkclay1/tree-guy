import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import worker from "../src/worker.js";

function database() {
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec(readFileSync(new URL("../migrations/0001_portal.sql", import.meta.url), "utf8"));
  return {
    close: () => sqlite.close(),
    prepare(sql) {
      let params = [];
      return {
        bind(...args) { params = args; return this; },
        async first() { return sqlite.prepare(sql).get(...params) || null; },
        async all() { return { results: sqlite.prepare(sql).all(...params) }; },
        async run() { return { meta: { changes: Number(sqlite.prepare(sql).run(...params).changes) } }; }
      };
    }
  };
}

test("temporarily free customer and tree professional workflows stay private", async () => {
  const DB = database();
  const env = { DB, RTG_FREE_ACCESS: "true", ASSETS: { fetch: () => new Response("asset") } };
  async function call(path, { method = "GET", data, cookie, origin = "https://example.com", ip = "127.0.0.1" } = {}) {
    const headers = { "CF-Connecting-IP": ip };
    if (method !== "GET") headers.Origin = origin;
    if (data !== undefined) headers["Content-Type"] = "application/json";
    if (cookie) headers.Cookie = cookie;
    const response = await worker.fetch(new Request(`https://example.com${path}`, {
      method, headers, body: data === undefined ? undefined : JSON.stringify(data)
    }), env);
    return { status: response.status, cookie: response.headers.get("set-cookie")?.split(";")[0], body: await response.json() };
  }
  async function register(email, role) {
    return call("/api/portal/register", {
      method: "POST", data: { name: email, email, role, password: "A-long-unique-password!" }
    });
  }
  try {
    const client = await register("customer@example.com", "client");
    const tree = await register("tree@example.com", "tree");
    const otherClient = await register("other@example.com", "client");
    const otherTree = await register("other-tree@example.com", "tree");
    assert.equal(client.status, 201);
    assert.equal(tree.status, 201);
    assert.ok(tree.cookie.startsWith("__Host-rtg_session="));
    assert.equal((await call("/api/portal/me")).status, 401);
    assert.equal((await call("/api/customers")).status, 503);
    assert.equal((await call("/api/portal/contacts", {
      method: "POST", cookie: tree.cookie, origin: "https://attacker.example", data: { name: "Bad" }
    })).status, 403);

    const contact = await call("/api/portal/contacts", {
      method: "POST", cookie: tree.cookie, data: { name: "Alice", notes: "private" }
    });
    assert.equal(contact.status, 201);
    assert.equal((await call("/api/portal/contacts", { cookie: otherTree.cookie })).body.contacts.length, 0);
    assert.equal((await call(`/api/portal/contacts/${contact.body.contact.id}`, {
      method: "PATCH", cookie: otherTree.cookie, data: { name: "Stolen" }
    })).status, 404);
    assert.equal((await call(`/api/portal/contacts/${contact.body.contact.id}`, {
      method: "PATCH", cookie: tree.cookie, data: { name: "Updated" }
    })).status, 200);
    assert.equal((await call("/api/portal/contacts", { cookie: tree.cookie })).body.contacts[0].name, "Updated");
    const lead = await call("/api/portal/leads", {
      method: "POST", cookie: client.cookie,
      data: { title: "Remove oak", description: "Damaged limb", city: "Athens", state: "GA" }
    });
    assert.equal(lead.status, 201);
    assert.equal((await call("/api/portal/leads", { cookie: client.cookie })).body.leads.length, 1);
    assert.equal((await call("/api/portal/leads", { cookie: otherClient.cookie })).body.leads.length, 0);
    assert.equal((await call("/api/portal/leads?q=athens", { cookie: tree.cookie })).body.leads.length, 1);
    assert.equal((await call("/api/portal/leads?q=othercity", { cookie: tree.cookie })).body.leads.length, 0);
    assert.equal((await call("/api/portal/leads", { method: "POST", cookie: tree.cookie, data: {} })).status, 404);
    assert.equal((await call("/api/portal/threads/11111111-1111-1111-1111-111111111111/messages", { cookie: client.cookie })).status, 404);
    const thread = await call("/api/portal/threads", {
      method: "POST", cookie: tree.cookie, data: { lead_id: lead.body.lead.id }
    });
    assert.equal(thread.status, 201);
    const threadId = thread.body.thread.id;
    const sameThread = await call("/api/portal/threads", {
      method: "POST", cookie: tree.cookie, data: { lead_id: lead.body.lead.id }
    });
    assert.equal(sameThread.body.thread.id, threadId);
    const messagePath = `/api/portal/threads/${threadId}/messages`;
    assert.equal((await call(messagePath, { method: "POST", cookie: tree.cookie, data: { body: "Can I help?" } })).status, 201);
    assert.equal((await call(messagePath, { method: "POST", cookie: client.cookie, data: { body: "Hello" } })).status, 201);
    assert.deepEqual((await call(messagePath, { cookie: client.cookie })).body.messages.map(m => m.body), ["Can I help?", "Hello"]);
    assert.equal((await call(messagePath, { cookie: otherClient.cookie })).status, 404);
    assert.equal((await call(messagePath, { cookie: otherTree.cookie })).status, 404);
    assert.equal((await call(messagePath, { method: "POST", cookie: otherClient.cookie, data: { body: "Intrusion" } })).status, 404);
    assert.equal((await call("/api/portal/logout", { method: "POST", cookie: tree.cookie })).status, 200);
    assert.equal((await call("/api/portal/me", { cookie: tree.cookie })).status, 401);
    assert.equal((await call("/api/portal/login", {
      method: "POST", data: { email: "tree@example.com", password: "wrong" }
    })).status, 401);
    assert.equal((await call("/api/portal/login", {
      method: "POST", data: { email: "tree@example.com", password: "A-long-unique-password!" }
    })).status, 200);
    env.RTG_FREE_ACCESS = "false";
    assert.equal((await call("/api/portal/contacts", { cookie: otherTree.cookie })).status, 503);
    assert.equal((await call("/api/portal/leads", {
      method: "POST", cookie: client.cookie,
      data: { title: "Test", description: "Test", city: "Athens", state: "GA" }
    })).status, 503);
  } finally {
    DB.close();
  }
});
