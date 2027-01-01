# Real Tree Guy Online

- **Clients** make a profile, describe tree work (photos, budget meter, haul-away, hazards, access), and pay **$10 per post**.
- Each post reaches **at most 10** nearby tree guys, who see the client's details and can bid.
- **Tree guys** pay **$30/month** for leads, bidding and a social side (posts, photos, likes, comments, friends).

| Folder | Cloudflare | What it is |
| --- | --- | --- |
| `worker/` | Worker `rtg-api` | API, using D1 `rtg-db` and R2 `rtg-online` |
| `web/` | Pages `rtg-online` | Website; `/api/*` is passed to the Worker |

## Go live

1. **Payhip:** create a $10 product ("Job post") and a $30/month membership. Each product key is the
   code at the end of its link, `https://payhip.com/b/XXXXX`. Put them in `PAYHIP_POST_KEY` and
   `PAYHIP_SUB_KEY` in `worker/wrangler.toml`.
2. **GitHub:** under Settings → Secrets and variables → Actions add `CLOUDFLARE_API_TOKEN`
   (permissions to edit Workers, Pages, D1 and R2) and `CLOUDFLARE_ACCOUNT_ID`.
3. Run **Actions → Deploy → Run workflow**. It creates the tables, the Worker and the Pages project.
   The D1 database and R2 bucket named in `worker/wrangler.toml` must already exist in that account.
4. **Payhip secret:** `cd worker && npx wrangler secret put PAYHIP_API_KEY` (or add it in the
   Cloudflare dashboard) using the key from Payhip → Settings → Developer.
5. **Webhook:** on the same Payhip page set the URL to `https://YOUR-SITE/api/payhip/webhook` and
   tick `paid`, `refunded`, `subscription.created`, `subscription.deleted`.
6. Buy each product once and check that the account unlocks.

If the Pages project `rtg-online` already exists and is connected to Git, set its root directory to `web`.
The old `rtg` Worker is no longer used; disable it in Cloudflare after the new site works.

## How payments are matched

Payhip identifies buyers by **email**, so people must check out with the same email as their account.

## Run locally

Node.js 24:

```sh
npm install
npm test
npm run db:local
npm run dev:api   # terminal 1
npm run dev:web   # terminal 2, then open the URL it prints
```

To skip payments while testing, create `worker/.dev.vars` containing `FREE_ACCESS=true`.

## Not built yet

Password reset, email verification (without it, someone could register another person's email first),
new-lead email/text alerts, content reporting/admin tools, and a privacy policy and terms.
Add these before a wide public launch.
