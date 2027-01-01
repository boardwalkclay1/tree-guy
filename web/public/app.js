const app = document.querySelector("#app");
const nav = document.querySelector("#nav");
const notice = document.querySelector("#notice");

const SERVICES = ["Tree removal", "Trimming / pruning", "Debris removal", "Stump grinding", "Storm cleanup", "Emergency", "Lot clearing", "Other"];
const HAZARDS = ["Near power lines", "Over a house or structure", "Near a fence", "Leaning or cracked", "Dead tree"];

let me = null;
let billing = {};

// Every value placed into html`` is escaped unless it is itself html``.
class Html { constructor(s) { this.s = s; } }
const escape = (v) => String(v).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const render = (v) =>
  Array.isArray(v) ? v.map(render).join("") : v instanceof Html ? v.s : v === false || v == null ? "" : escape(v);
const html = (strings, ...values) => new Html(strings.reduce((out, s, i) => out + render(values[i - 1]) + s));

function say(message, error = false) {
  notice.textContent = message;
  notice.hidden = !message;
  notice.classList.toggle("error", error);
}

async function api(path, { method = "GET", json, raw } = {}) {
  const res = await fetch(`/api${path}`, {
    method,
    headers: json ? { "Content-Type": "application/json" } : raw ? { "Content-Type": raw.type } : {},
    body: json ? JSON.stringify(json) : raw,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || "Something went wrong"), { status: res.status, code: data.code });
  return data;
}

// Shrinks photos before upload. Re-encoding also strips GPS data from phone pictures.
async function uploadPhotos(files) {
  const ids = [];
  for (const file of files) {
    const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" }).catch(() => {
      throw new Error(`${file.name} is not a supported photo`);
    });
    const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise((done) => canvas.toBlob(done, "image/jpeg", 0.85));
    ids.push((await api("/photos", { method: "POST", raw: blob })).id);
  }
  return ids;
}

const photos = (ids) => ids.length > 0 && html`<div class="photos">${ids.map((id) =>
  html`<a href="/api/photos/${id}" target="_blank" rel="noopener"><img src="/api/photos/${id}" alt="Photo" loading="lazy"></a>`)}</div>`;
const avatar = (id) => id ? html`<img class="avatar" src="/api/photos/${id}" alt="">` : html`<span class="avatar"></span>`;
const when = (seconds) => new Date(seconds * 1000).toLocaleString();
const money = (n) => `$${Number(n).toLocaleString()}`;
const field = (label, name, attrs = "", value = "") =>
  html`<label>${label}<input name="${name}" value="${value}" ${new Html(attrs)}></label>`;
const button = (label, action, id, plain = true) =>
  html`<button type="button" class="${plain ? "plain" : ""}" data-action="${action}" data-id="${id}">${label}</button>`;

const payLink = (url, label) => url
  ? html`<a class="button" href="${url}" target="_blank" rel="noopener">${label}</a>`
  : html`<span class="muted">Payments are not set up yet.</span>`;

function membershipWall() {
  return html`<div class="card">
    <h1>Tree guy membership — $30/month</h1>
    <p>Get nearby leads, bid on jobs, and join the tree guy community.</p>
    ${payLink(billing.subscription, "Subscribe with Payhip")}
    <p class="muted">Check out with <strong>${me.email}</strong>, then ${button("check again", "refresh", "")}</p>
  </div>`;
}

function authView() {
  return html`
  <div class="card">
    <h1>Real Tree Guy Online</h1>
    <p>Need tree work? Post your job with photos for <strong>$10</strong>. Up to 10 nearby tree guys get your lead.</p>
    <p>Tree guys: <strong>$30/month</strong> for leads, bidding and the community.</p>
  </div>
  <form class="card" data-form="login">
    <h2>Sign in</h2>
    ${field("Email", "email", 'type="email" required autocomplete="email"')}
    ${field("Password", "password", 'type="password" required autocomplete="current-password"')}
    <button>Sign in</button>
  </form>
  <form class="card" data-form="register">
    <h2>Create account</h2>
    <fieldset><legend>I am</legend>
      <label><input type="radio" name="role" value="client" required>A client who needs tree work</label>
      <label><input type="radio" name="role" value="tree">A tree guy</label>
    </fieldset>
    ${field("Name", "name", 'required maxlength="80" autocomplete="name"')}
    ${field("Email", "email", 'type="email" required autocomplete="email"')}
    ${field("Password (10+ characters)", "password", 'type="password" required minlength="10" autocomplete="new-password"')}
    ${field("ZIP code", "zip", 'required pattern="\\d{5}" inputmode="numeric" maxlength="5"')}
    <button>Create account</button>
  </form>`;
}

function profileView() {
  const tree = me.role === "tree";
  return html`
  <form class="card" data-form="profile">
    <h1>My profile</h1>
    <div class="row">${avatar(me.avatar_id)}<span class="muted">${me.email}</span></div>
    <label>Profile photo<input type="file" name="avatar" accept="image/*"></label>
    ${field("Name", "name", 'required maxlength="80"', me.name)}
    ${tree && field("Company", "company", 'maxlength="100"', me.company)}
    ${field("Phone", "phone", 'type="tel" maxlength="30"', me.phone)}
    ${field("ZIP code", "zip", 'required pattern="\\d{5}" maxlength="5"', me.zip)}
    ${tree && field("Send me leads within (miles)", "radius_miles", 'type="number" min="1" max="200" required', me.radius_miles)}
    <label>About me<textarea name="bio" rows="4" maxlength="1000">${me.bio}</textarea></label>
    <button>Save profile</button>
  </form>
  <div class="card">
    ${tree
      ? html`<h2>Membership</h2>${me.subscribed
        ? html`<p>Active ✅ <span class="muted">Manage or cancel from your Payhip receipt email.</span></p>`
        : payLink(billing.subscription, "Subscribe — $30/month")}`
      : html`<h2>Job posts — $10 each</h2>
        ${billing.free
          ? html`<p>Posting is free during testing.</p>`
          : html`<p>You have <strong>${me.credits}</strong> paid post(s) ready.</p>
            ${payLink(billing.post, "Buy a post — $10")}<p class="muted">Check out with <strong>${me.email}</strong>.</p>`}
        <p><a href="#/new">Post tree work</a></p>`}
  </div>`;
}

const jobDetails = (job) => html`
  <p>${job.services.map((s) => html`<span class="tag">${s}</span> `)}</p>
  <p class="pre">${job.description}</p>
  <p><span class="meter">${money(job.budget_min)} – ${money(job.budget_max)}</span> budget</p>
  <p class="muted">
    ${job.haul_away ? "Haul wood and debris away" : "Leave wood and debris on site"} · ${job.tree_count} tree(s)
    ${job.tree_height && `· height ${job.tree_height}`} · ${job.urgency} · contact by ${job.contact_pref}
    ${job.hazards.length > 0 && html`<br>⚠️ ${job.hazards.join(", ")}`}
    ${job.access_notes && html`<br>Access: ${job.access_notes}`}
  </p>
  ${photos(job.photos)}`;

async function clientJobs() {
  const { jobs } = await api("/jobs");
  return html`
  <div class="row between"><h1>My jobs</h1><a class="button" href="#/new">Post a job</a></div>
  ${!billing.free && html`<div class="card row between"><span>Paid posts ready: <strong>${me.credits}</strong></span>
    <span class="row">${payLink(billing.post, "Buy a post — $10")}${button("Refresh", "refresh", "")}</span></div>`}
  ${jobs.length === 0 && html`<p class="muted">No jobs yet.</p>`}
  ${jobs.map((job) => html`
    <article class="card">
      <div class="row between"><h2>${job.title}</h2><span class="tag">${job.status}</span></div>
      <p class="muted">${job.address}, ${job.city} ${job.zip}</p>
      ${jobDetails(job)}
      ${job.status === "draft"
        ? html`<p class="row">${button(billing.free ? "Post job" : "Post job (uses one $10 post)", "publish", job.id, false)}${button("Delete draft", "delete-job", job.id)}</p>`
        : html`<p class="muted">Sent to ${job.seen_by} of 10 tree guys</p>
          <h3>Bids (${job.bids.length})</h3>
          ${job.bids.map((bid) => html`
            <div class="card">
              <div class="row">${avatar(bid.avatar_id)}<strong>${bid.company || bid.name}</strong><span class="meter">${money(bid.amount)}</span>
                ${bid.status !== "pending" && html`<span class="tag">${bid.status}</span>`}</div>
              <p class="pre">${bid.message}</p>
              <p class="muted">${bid.name} · ${bid.city} · ${bid.phone} · <a href="mailto:${bid.email}">${bid.email}</a></p>
              ${job.status === "open" && button("Accept bid", "accept", bid.id, false)}
            </div>`)}
          ${job.status !== "closed" && button("Close job", "close-job", job.id)}`}
    </article>`)}`;
}

function newJobView() {
  const checks = (name, list) => list.map((item) => html`<label><input type="checkbox" name="${name}" value="${item}">${item}</label>`);
  return html`
  <form class="card" data-form="job">
    <h1>What tree work do you need?</h1>
    ${field("Short title", "title", 'required maxlength="100" placeholder="Remove dead oak in back yard"')}
    <fieldset><legend>Type of work</legend>${checks("services", SERVICES)}</fieldset>
    <label>Describe the job<textarea name="description" rows="5" required maxlength="3000"></textarea></label>
    <label>Photos (up to 8)<input type="file" name="photos" accept="image/*" multiple></label>
    <fieldset><legend>Budget meter: <output class="meter" id="budget"></output></legend>
      <label class="wide">From<input type="range" name="budget_min" min="0" max="20000" step="100" value="300"></label>
      <label class="wide">Up to<input type="range" name="budget_max" min="0" max="20000" step="100" value="1500"></label>
    </fieldset>
    <label><input type="checkbox" name="haul_away" checked>Haul away wood and debris</label>
    ${field("Number of trees", "tree_count", 'type="number" min="0" max="1000" required', 1)}
    ${field("Approximate tree height", "tree_height", 'maxlength="50" placeholder="About 40 ft"')}
    <fieldset><legend>Anything the tree guy should watch for</legend>${checks("hazards", HAZARDS)}</fieldset>
    <label>Access (gates, slopes, parking, pets)<textarea name="access_notes" rows="2" maxlength="500"></textarea></label>
    <label>When<select name="urgency">${["Flexible", "This month", "This week", "Emergency"].map((v) => html`<option>${v}</option>`)}</select></label>
    ${field("Street address", "address", 'required maxlength="200" autocomplete="street-address"')}
    ${field("ZIP code", "zip", 'required pattern="\\d{5}" maxlength="5"', me.zip)}
    ${field("Phone", "phone", 'type="tel" required maxlength="30"', me.phone)}
    <label>Best way to reach you<select name="contact_pref">${["Call", "Text", "Email"].map((v) => html`<option>${v}</option>`)}</select></label>
    <p class="muted">Your contact details and address are shared only with the (up to 10) tree guys who receive this lead.</p>
    <button>Save job</button>
  </form>`;
}

async function leadsView() {
  const { leads } = await api("/leads");
  return html`
  <h1>Leads near you</h1>
  ${leads.length === 0 && html`<p class="muted">No leads within ${me.radius_miles} miles yet. You can widen your radius in your profile.</p>`}
  ${leads.map((job) => html`
    <article class="card">
      <div class="row between"><h2>${job.title}</h2><span class="tag">${job.miles} mi · ${job.status}</span></div>
      <p><strong>${job.client_name}</strong> · <a href="tel:${job.phone}">${job.phone}</a> · <a href="mailto:${job.client_email}">${job.client_email}</a><br>
      <span class="muted">${job.address}, ${job.city} ${job.zip}</span></p>
      ${jobDetails(job)}
      ${job.bid_status && html`<p>Your bid: <strong>${money(job.bid_amount)}</strong> <span class="tag">${job.bid_status}</span></p>`}
      ${job.status === "open" && html`
        <form data-form="bid" data-id="${job.id}">
          ${field("Your price ($)", "amount", 'type="number" min="1" max="1000000" required', job.bid_amount)}
          <label>Message<textarea name="message" rows="2" required maxlength="1000">${job.bid_message}</textarea></label>
          <button>${job.bid_status ? "Update bid" : "Send bid"}</button>
        </form>`}
    </article>`)}`;
}

const postView = (post) => html`
  <article class="card">
    <div class="row">${avatar(post.avatar_id)}<div><a href="#/u/${post.author_id}"><strong>${post.name}</strong></a>
      <div class="muted">${post.company && `${post.company} · `}${when(post.created_at)}</div></div></div>
    <p class="pre">${post.body}</p>
    ${photos(post.photos)}
    <p class="row">
      ${button(`${post.liked ? "❤️" : "🤍"} ${post.likes}`, post.liked ? "unlike" : "like", post.id)}
      ${post.author_id === me.id && button("Delete", "delete-post", post.id)}
    </p>
    ${post.comments.map((c) => html`<p><a href="#/u/${c.author_id}"><strong>${c.name}</strong></a> ${c.body}
      ${(c.author_id === me.id || post.author_id === me.id) && button("×", "delete-comment", c.id)}</p>`)}
    <form class="row" data-form="comment" data-id="${post.id}">
      <input class="grow" name="body" aria-label="Comment" placeholder="Write a comment" required maxlength="1000">
      <button>Send</button>
    </form>
  </article>`;

const olderButton = (posts, filter) => posts.length === 20 &&
  button("Older posts", "older", `${filter}before=${posts.at(-1).created_at}`);

async function feedView(friendsOnly) {
  const { posts } = await api(`/posts${friendsOnly ? "?friends=1" : ""}`);
  return html`
  <form class="card" data-form="post">
    <label>Share with the crew<textarea name="body" rows="3" maxlength="3000"></textarea></label>
    <label>Photos (up to 6)<input type="file" name="photos" accept="image/*" multiple></label>
    <button>Post</button>
  </form>
  <p class="row"><a href="#/feed">Everyone</a><a href="#/feed/friends">Friends only</a></p>
  ${posts.map(postView)}
  ${olderButton(posts, friendsOnly ? "friends=1&" : "")}
  ${posts.length === 0 && html`<p class="muted">Nothing here yet.</p>`}`;
}

const friendButtons = (p) => ({
  none: () => button("Add friend", "friend", p.id, false),
  sent: () => button("Cancel request", "unfriend", p.id),
  received: () => html`${button("Accept friend", "friend", p.id, false)} ${button("Decline", "unfriend", p.id)}`,
  friends: () => button("Unfriend", "unfriend", p.id),
})[p.friendship]();

const personCard = (p) => html`
  <div class="card row between">
    <div class="row">${avatar(p.avatar_id)}<div><a href="#/u/${p.id}"><strong>${p.name}</strong></a>
      <div class="muted">${p.company && `${p.company} · `}${p.city}</div></div></div>
    <div>${friendButtons(p)}</div>
  </div>`;

async function peopleView(query) {
  const { people } = await api(`/people?q=${encodeURIComponent(query)}`);
  return html`
  <h1>Tree guys</h1>
  <form class="row card" data-form="search">
    <input class="grow" name="q" aria-label="Search by name, company or city" placeholder="Name, company or city" maxlength="40" value="${query}">
    <button>Search</button>
  </form>
  ${people.map(personCard)}`;
}

async function personView(id) {
  if (id === me.id) return profileView();
  const [{ person }, { posts }] = await Promise.all([api(`/people/${id}`), api(`/posts?author=${id}`)]);
  return html`${personCard(person)}${person.bio && html`<div class="card pre">${person.bio}</div>`}
    ${posts.map(postView)}${olderButton(posts, `author=${person.id}&`)}`;
}

let current = 0;
async function show() {
  const ticket = ++current;
  const [page = "", arg = ""] = location.hash.replace(/^#\/?/, "").split("/");
  const links = !me ? [] : me.role === "tree"
    ? [["leads", "Leads"], ["feed", "Feed"], ["people", "Friends"], ["profile", "Profile"]]
    : [["jobs", "My jobs"], ["new", "Post a job"], ["profile", "Profile"]];
  nav.innerHTML = render(html`${links.map(([h, l]) => html`<a href="#/${h}">${l}</a>`)}${me && button("Sign out", "logout", "")}`);

  let view;
  try {
    if (!me) view = authView();
    else if (page === "profile") view = profileView();
    else if (me.role === "client") view = page === "new" ? newJobView() : await clientJobs();
    else if (!me.subscribed) view = membershipWall();
    else if (page === "feed") view = await feedView(arg === "friends");
    else if (page === "people") view = await peopleView(decodeURIComponent(arg));
    else if (page === "u") view = await personView(arg);
    else view = await leadsView();
  } catch (error) {
    if (error.status === 401) { me = null; return show(); }
    view = html`<p>${error.message}</p>`;
  }
  if (ticket !== current) return;
  app.innerHTML = render(view);
  updateBudget();
}

async function loadMe() {
  me = await api("/me").then((d) => d.user, (e) => { if (e.status === 401) return null; throw e; });
}

function updateBudget(changed) {
  const output = document.querySelector("#budget");
  if (!output) return;
  const { budget_min: min, budget_max: max } = output.closest("form").elements;
  if (Number(max.value) < Number(min.value)) {
    if (changed === max) min.value = max.value;
    else max.value = min.value;
  }
  output.textContent = `${money(min.value)} – ${money(max.value)}`;
}

// Form and button handlers return false when the page should not be redrawn.
const forms = {
  async login(data) {
    me = (await api("/login", { method: "POST", json: data })).user;
  },
  async register(data) {
    me = (await api("/register", { method: "POST", json: data })).user;
    location.hash = me.role === "tree" ? "#/leads" : "#/new";
  },
  async profile(data, form) {
    const [avatar_id] = await uploadPhotos(form.elements.avatar.files);
    me = (await api("/me", { method: "PUT", json: { ...data, avatar: undefined, avatar_id } })).user;
    say("Profile saved");
  },
  async job(data, form) {
    const all = new FormData(form);
    const files = form.elements.photos.files;
    if (files.length > 8) throw new Error("Choose up to 8 photos");
    if (!all.getAll("services").length) throw new Error("Choose at least one type of work");
    await api("/jobs", { method: "POST", json: {
      ...data,
      services: all.getAll("services"),
      hazards: all.getAll("hazards"),
      haul_away: form.elements.haul_away.checked,
      budget_min: Number(data.budget_min),
      budget_max: Number(data.budget_max),
      photos: await uploadPhotos(files),
    } });
    say("Job saved. Post it below to send it to tree guys.");
    location.hash = "#/jobs";
    return false;
  },
  async bid(data, form) {
    await api(`/leads/${form.dataset.id}/bid`, { method: "POST", json: data });
    say("Bid sent");
  },
  async post(data, form) {
    const files = form.elements.photos.files;
    if (files.length > 6) throw new Error("Choose up to 6 photos");
    await api("/posts", { method: "POST", json: { body: data.body, photos: await uploadPhotos(files) } });
  },
  async comment(data, form) {
    await api(`/posts/${form.dataset.id}/comments`, { method: "POST", json: data });
  },
  search(data) {
    location.hash = `#/people/${encodeURIComponent(data.q)}`;
    return false;
  },
};

const actions = {
  async logout() { await api("/logout", { method: "POST" }); me = null; location.hash = "#/"; },
  refresh: loadMe,
  async publish(id) {
    try {
      await api(`/jobs/${id}/publish`, { method: "POST" });
    } catch (error) {
      if (error.code !== "payment_required") throw error;
      say("Buy a $10 post using your account email, then press Refresh and post again.", true);
      return false;
    }
    await loadMe();
    say("Job posted! Nearby tree guys can now see it.");
  },
  "delete-job": async (id) => confirm("Delete this draft?") && void await api(`/jobs/${id}`, { method: "DELETE" }),
  "close-job": async (id) => confirm("Close this job?") && void await api(`/jobs/${id}/close`, { method: "POST" }),
  accept: async (id) => confirm("Accept this bid?") && void await api(`/bids/${id}/accept`, { method: "POST" }),
  like: (id) => api(`/posts/${id}/like`, { method: "PUT" }),
  unlike: (id) => api(`/posts/${id}/like`, { method: "DELETE" }),
  "delete-post": async (id) => confirm("Delete this post?") && void await api(`/posts/${id}`, { method: "DELETE" }),
  "delete-comment": (id) => api(`/comments/${id}`, { method: "DELETE" }),
  friend: (id) => api(`/friends/${id}`, { method: "PUT" }),
  unfriend: (id) => api(`/friends/${id}`, { method: "DELETE" }),
  async older(query, element) {
    const { posts } = await api(`/posts?${query}`);
    element.outerHTML = render(html`${posts.map(postView)}${olderButton(posts, query.replace(/before=\d+/, ""))}`);
    return false;
  },
};

async function run(control, task) {
  say("");
  if (control) control.disabled = true;
  try {
    const hash = location.hash;
    const result = await task();
    // A changed hash redraws through the hashchange event.
    if (result !== false && location.hash === hash) {
      const y = scrollY;
      await show();
      scrollTo(0, y);
    }
  } catch (error) {
    say(error.message, true);
    if (error.code === "subscription_required") { await loadMe(); await show(); }
  } finally {
    if (control) control.disabled = false;
  }
}

document.addEventListener("submit", (event) => {
  event.preventDefault();
  const form = event.target;
  const data = Object.fromEntries(new FormData(form));
  run(event.submitter, () => forms[form.dataset.form](data, form));
});
document.addEventListener("click", (event) => {
  const target = event.target.closest("[data-action]");
  if (target) run(target, () => actions[target.dataset.action](target.dataset.id, target));
});
document.addEventListener("input", (event) => { if (event.target.type === "range") updateBudget(event.target); });
addEventListener("hashchange", () => { scrollTo(0, 0); show(); });

try {
  billing = await api("/billing");
  await loadMe();
  await show();
} catch {
  app.textContent = "Could not reach the server. Please reload.";
}
