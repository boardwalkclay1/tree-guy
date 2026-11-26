import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import worker from "../src/worker.js";

function database() {
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec(readFileSync(new URL("../migrations/0001_portal.sql", import.meta.url), "utf8"));
  sqlite.exec(readFileSync(new URL("../migrations/0002_account_email.sql", import.meta.url), "utf8"));
  return {
    close: () => sqlite.close(),
    async batch(statements) {
      sqlite.exec("BEGIN");
      try {
        const results = [];
        for (const statement of statements) results.push(await statement.run());
        sqlite.exec("COMMIT");
        return results;
      } catch (error) {
        sqlite.exec("ROLLBACK");
        throw error;
      }
    },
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

test("accounts and payment gates fail closed", async () => {
  const DB = database();
  const mail = [];
  const env = { DB, EMAIL: { send: async message => mail.push(message) }, MAIL_FROM: "support@realtreeguy.com",
    APP_ORIGIN: "https://example.com", ASSETS: { fetch: () => new Response("asset") } };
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
    const registration = await call("/api/portal/register", {
      method: "POST", data: { name: email, email, role, password: "A-long-unique-password!" }
    });
    assert.equal(registration.status, 201);
    const token = new URL(mail.at(-1).text.match(/https:\/\/\S+/)[0]).searchParams.get("verify");
    assert.equal((await call("/api/portal/email/confirm", { method: "POST", data: { purpose: "verify", token } })).status, 200);
    return call("/api/portal/login", { method: "POST", data: { email, password: "A-long-unique-password!" } });
  }
  try {
    const client = await register("customer@example.com", "client");
    const tree = await register("tree@example.com", "tree");
    const otherClient = await register("other@example.com", "client");
    assert.equal(client.status, 200);
    assert.equal(tree.status, 200);
    assert.ok(tree.cookie.startsWith("__Host-rtg_session="));
    assert.equal((await call("/api/portal/me")).status, 401);
    assert.equal((await call("/api/customers")).status, 503);
    assert.equal((await call("/api/portal/contacts", {
      method: "POST", cookie: tree.cookie, origin: "https://attacker.example", data: { name: "Bad" }
    })).status, 403);

    const contact = await call("/api/portal/contacts", {
      method: "POST", cookie: tree.cookie, data: { name: "Alice", notes: "private" }
    });

    test("email verification and password reset use one-time links and revoke sessions", async () => {
      const DB = database();
      const mail = [];
      const env = { DB, EMAIL: { send: async message => mail.push(message) }, MAIL_FROM: "support@realtreeguy.com", APP_ORIGIN: "https://example.com" };
      async function call(path, data, cookie) {
        const headers = { Origin: "https://example.com", "Content-Type": "application/json", "CF-Connecting-IP": "127.0.0.2" };
        if (cookie) headers.Cookie = cookie;
        const response = await worker.fetch(new Request(`https://example.com/api/portal/${path}`, {
          method: "POST", headers, body: JSON.stringify(data)
        }), env);
        return { status: response.status, cookie: response.headers.get("set-cookie")?.split(";")[0] };
      }
      const token = purpose => new URL(mail.at(-1).text.match(/https:\/\/\S+/)[0]).searchParams.get(purpose);
      try {
        const email = "client@example.com";
        const password = "A-long-unique-password!";
        assert.equal((await call("register", { name: "Client", email, password, role: "client" })).status, 201);
        assert.equal((await call("login", { email, password })).status, 403);
        const verify = token("verify");
        assert.equal((await call("email/confirm", { purpose: "verify", token: verify })).status, 200);
        assert.equal((await call("email/confirm", { purpose: "verify", token: verify })).status, 400);
        const login = await call("login", { email, password });
        assert.equal(login.status, 200);
        assert.equal((await call("email", { email, purpose: "reset" })).status, 200);
        const expired = token("reset");
        await DB.prepare("UPDATE portal_email_tokens SET expires_at = 0 WHERE purpose = 'reset'").run();
        assert.equal((await call("email/confirm", { purpose: "reset", token: expired, password: "A-new-unique-password!" })).status, 400);
        assert.equal((await call("email", { email, purpose: "reset" })).status, 200);
        const reset = token("reset");
        assert.equal((await call("email/confirm", { purpose: "reset", token: reset, password: "A-new-unique-password!" })).status, 200);
        assert.equal((await call("email/confirm", { purpose: "reset", token: reset, password: "Another-password!" })).status, 400);
        assert.equal((await call("logout", {}, login.cookie)).status, 401);
        assert.equal((await call("login", { email, password })).status, 401);
        assert.equal((await call("login", { email, password: "A-new-unique-password!" })).status, 200);
        const before = mail.length;
        assert.equal((await call("email", { email: "unknown@example.com", purpose: "reset" })).status, 200);
        assert.equal(mail.length, before);
      } finally {
        DB.close();
      }
    });
    assert.equal(contact.status, 503);
    assert.match(contact.body.error, /\$30 monthly/);
    const lead = await call("/api/portal/leads", {
      method: "POST", cookie: client.cookie,
      data: { title: "Remove oak", description: "Damaged limb", city: "Athens", state: "GA" }
    });
    assert.equal(lead.status, 503);
    assert.match(lead.body.error, /\$10/);
    assert.equal((await call("/api/portal/leads", { cookie: client.cookie })).body.leads.length, 0);
    assert.equal((await call("/api/portal/threads/11111111-1111-1111-1111-111111111111/messages", { cookie: client.cookie })).status, 404);
    const leadId = crypto.randomUUID();
    const threadId = crypto.randomUUID();
    await DB.prepare("INSERT INTO portal_leads (id, client_id, title, description, city, state, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)")
      .bind(leadId, client.body.user.id, "Oak", "Prune", "Athens", "GA", new Date().toISOString()).run();
    await DB.prepare("INSERT INTO portal_threads (id, lead_id, tree_id, created_at) VALUES (?, ?, ?, ?)")
      .bind(threadId, leadId, tree.body.user.id, new Date().toISOString()).run();
    const messagePath = `/api/portal/threads/${threadId}/messages`;
    assert.equal((await call(messagePath, { method: "POST", cookie: client.cookie, data: { body: "Hello" } })).status, 201);
    assert.equal((await call(messagePath, { cookie: client.cookie })).body.messages[0].body, "Hello");
    assert.equal((await call(messagePath, { cookie: otherClient.cookie })).status, 404);
    assert.equal((await call(messagePath, { method: "POST", cookie: otherClient.cookie, data: { body: "Intrusion" } })).status, 404);
    assert.equal((await call("/api/portal/logout", { method: "POST", cookie: tree.cookie })).status, 200);
    assert.equal((await call("/api/portal/me", { cookie: tree.cookie })).status, 401);
    assert.equal((await call("/api/portal/login", {
      method: "POST", data: { email: "tree@example.com", password: "wrong" }
    })).status, 401);
    assert.equal((await call("/api/portal/login", {
      method: "POST", data: { email: "tree@example.com", password: "A-long-unique-password!" }
    })).status, 200);
  } finally {
    DB.close();
  }
});
