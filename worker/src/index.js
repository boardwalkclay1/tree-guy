import { fail, HttpError, json } from "./util.js";
import * as accounts from "./accounts.js";
import * as billing from "./billing.js";
import * as jobs from "./jobs.js";
import * as photos from "./photos.js";
import * as social from "./social.js";

// [method, path, who, handler]. ":id" matches one path segment.
// who: public | user | client | tree (tree also requires an active subscription)
const routes = [
  ["POST", "/api/register", "public", (c) => accounts.register(c.request, c.env)],
  ["POST", "/api/login", "public", (c) => accounts.login(c.request, c.env)],
  ["POST", "/api/logout", "public", (c) => accounts.logout(c.request, c.env)],
  ["GET", "/api/billing", "public", (c) => billing.billingLinks(c.env)],
  ["POST", "/api/payhip/webhook", "public", (c) => billing.webhook(c.request, c.env)],

  ["GET", "/api/me", "user", async (c) => json({ user: await accounts.publicMe(c.env, c.user) })],
  ["PUT", "/api/me", "user", (c) => accounts.updateProfile(c.request, c.env, c.user)],
  ["POST", "/api/photos", "user", (c) => photos.upload(c.request, c.env, c.user)],
  ["GET", "/api/photos/:id", "user", (c) => photos.servePhoto(c.env, c.user, c.id)],

  ["GET", "/api/jobs", "client", (c) => jobs.myJobs(c.env, c.user)],
  ["POST", "/api/jobs", "client", (c) => jobs.createJob(c.request, c.env, c.user)],
  ["POST", "/api/jobs/:id/publish", "client", (c) => jobs.publishJob(c.env, c.user, c.id)],
  ["POST", "/api/jobs/:id/close", "client", (c) => jobs.closeJob(c.env, c.user, c.id)],
  ["DELETE", "/api/jobs/:id", "client", (c) => jobs.deleteDraft(c.env, c.user, c.id)],
  ["POST", "/api/bids/:id/accept", "client", (c) => jobs.acceptBid(c.env, c.user, c.id)],

  ["GET", "/api/leads", "tree", (c) => jobs.leads(c.env, c.user)],
  ["POST", "/api/leads/:id/bid", "tree", (c) => jobs.placeBid(c.request, c.env, c.user, c.id)],

  ["GET", "/api/posts", "tree", (c) => social.feed(c.env, c.user, c.url)],
  ["POST", "/api/posts", "tree", (c) => social.createPost(c.request, c.env, c.user)],
  ["DELETE", "/api/posts/:id", "tree", (c) => social.deletePost(c.env, c.user, c.id)],
  ["PUT", "/api/posts/:id/like", "tree", (c) => social.setLike(c.env, c.user, c.id, true)],
  ["DELETE", "/api/posts/:id/like", "tree", (c) => social.setLike(c.env, c.user, c.id, false)],
  ["POST", "/api/posts/:id/comments", "tree", (c) => social.addComment(c.request, c.env, c.user, c.id)],
  ["DELETE", "/api/comments/:id", "tree", (c) => social.deleteComment(c.env, c.user, c.id)],
  ["GET", "/api/people", "tree", (c) => social.people(c.env, c.user, c.url)],
  ["GET", "/api/people/:id", "tree", (c) => social.person(c.env, c.user, c.id)],
  ["PUT", "/api/friends/:id", "tree", (c) => social.addFriend(c.env, c.user, c.id)],
  ["DELETE", "/api/friends/:id", "tree", (c) => social.removeFriend(c.env, c.user, c.id)],
].map(([method, path, who, handler]) => ({
  method, who, handler, pattern: new RegExp(`^${path.replace(":id", "([\\w-]+)")}$`),
}));

async function handle(request, env) {
  const url = new URL(request.url);
  const route = routes.find((r) => r.method === request.method && r.pattern.test(url.pathname));
  if (!route) fail(404, "Not found");

  // Browsers send Origin on writes; reject other sites. Payhip sends none.
  const origin = request.headers.get("Origin");
  if (request.method !== "GET" && origin && origin !== url.origin) fail(403, "Cross-site request blocked");

  const context = { request, env, url, id: url.pathname.match(route.pattern)[1] };
  if (route.who !== "public") {
    context.user = await accounts.currentUser(request, env);
    if (!context.user) fail(401, "Please sign in");
    if (route.who !== "user" && context.user.role !== route.who) fail(403, "Not available for your account");
    if (route.who === "tree" && !(await billing.subscribed(env, context.user))) {
      fail(402, "An active $30/month membership is required", "subscription_required");
    }
  }
  return route.handler(context);
}

export default {
  async fetch(request, env) {
    try {
      return await handle(request, env);
    } catch (error) {
      if (error instanceof HttpError) return json({ error: error.message, code: error.code }, error.status);
      console.error(error);
      return json({ error: "Server error" }, 500);
    }
  },
};
