# Fast — a product starter for Cloudflare

A lean, product-agnostic SaaS starter. Clone it for each new idea, rename a few things, and spend your time on the product instead of the plumbing.

| Concern       | Choice                                                                                  |
| ------------- | --------------------------------------------------------------------------------------- |
| Runtime & PM  | **Bun** (installs, scripts, Astro, tests) — Wrangler runs on Node (see [Notes](#notes)) |
| Website       | **Astro 7** static site on **Cloudflare Pages**                                         |
| API           | **Hono** on **Cloudflare Workers**                                                      |
| Database      | **Cloudflare D1** (SQLite) with **Drizzle ORM** migrations                              |
| File storage  | **Cloudflare R2** (avatar uploads included)                                             |
| Auth          | **Better Auth** — email + password, Google, email verification, password reset          |
| Billing       | **Stripe** via Better Auth's Stripe plugin — monthly subscription, Checkout, portal     |
| Email         | **Cloudflare Email Service** (Workers binding) with responsive templates                |
| Analytics     | **PostHog** — client + server events, ad-blocker-proof reverse proxy                    |
| Styling       | **Tailwind CSS 4**, mobile first, light/dark themes (system default)                    |
| Content & SEO | Blog (Markdown/MDX), RSS, sitemap, robots, canonical URLs, JSON-LD, generated OG images |

## How it fits together

```
                         ┌──────────────── Cloudflare Pages (apps/web) ───────────────┐
 Browser ── one origin ──▶ static Astro pages  ·  /dashboard/* edge guard (cookie)    │
                         │ /api/*    ──service binding──▶ API Worker (apps/api)       │
                         │ /ingest/* ──reverse proxy────▶ PostHog                     │
                         └────────────────────────────────────────────────────────────┘
                                                          │
                     API Worker: Hono + Better Auth ──────┼── D1 (users, sessions, subscriptions)
                                                          ├── R2 (uploads)
                                                          ├── Email Service (transactional email)
                                                          ├── Rate limiting binding
                                                          └── Stripe (checkout, portal, webhooks)
```

The browser only ever talks to **one origin**. Pages Functions forward `/api/*` to the Worker over a service binding, so auth cookies are first-party and there's no CORS. In development, Astro's dev server does the same proxying.

## Quick start

**Prerequisites:** [Bun](https://bun.sh) 1.4+, and Node.js 22+ (used by Wrangler).

```sh
bun install
bun run setup            # or: bun run setup my-idea  (renames Cloudflare resources)
bun run dev              # → http://localhost:4321
```

That's it: sign up, verify your email (the link prints in your terminal), upload an avatar, explore the dashboard. Google sign-in, Stripe and PostHog stay disabled until you add their keys, and the UI explains what's missing.

## Make it yours (checklist for each new idea)

1. **Name & pitch:** `packages/shared/src/brand.ts`
2. **URLs, nav, footer, social links:** `apps/web/src/config/site.ts` (set `url` to your domain)
3. **Landing page copy** (hero, features, steps, testimonials, FAQ): `apps/web/src/config/landing.ts`
4. **Plans & prices:** `packages/shared/src/plans.ts` (display), plus one `STRIPE_PRICE_<PLAN>` secret per paid plan
5. **Colors:** the `--primary` / `--brand` tokens in `apps/web/src/styles/global.css` and `BRAND_COLOR` in `apps/api/src/emails/index.ts`
6. **Logo:** `apps/web/src/components/LogoMark.astro`, `apps/web/public/favicon.svg` and `apps/web/src/lib/icons.ts`. Favicons, app icons and OG images are generated from it at build time.
7. **Production URL for the API:** `APP_URL` in `apps/api/wrangler.jsonc`
8. **Legal pages:** `apps/web/src/pages/privacy.md` and `terms.md` (have them reviewed)
9. **Blog:** replace the posts in `apps/web/src/content/blog/`

## Configuration

Local secrets live in `apps/api/.dev.vars` (created by `bun run setup`); production secrets are set with `wrangler secret put`.

### Google sign-in

1. In [Google Cloud Console → Credentials](https://console.cloud.google.com/apis/credentials), create an **OAuth client ID** (Web application).
2. Add authorized redirect URIs:
   - `http://localhost:4321/api/auth/callback/google`
   - `https://YOUR_DOMAIN/api/auth/callback/google`
3. Put `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` in `.dev.vars`.

### Stripe billing

1. In Stripe, create a **Product** with a **monthly recurring Price**. Copy the price ID into `STRIPE_PRICE_PRO`.
2. Add `STRIPE_SECRET_KEY` (`sk_test_…` for development).
3. Webhooks:
   - **Local:** `stripe listen --forward-to localhost:4321/api/auth/stripe/webhook`, then copy the printed `whsec_…` into `STRIPE_WEBHOOK_SECRET`.
   - **Production:** add an endpoint at `https://YOUR_DOMAIN/api/auth/stripe/webhook` with these events: `checkout.session.completed`, `customer.subscription.created`, `customer.subscription.updated`, `customer.subscription.deleted`.
4. Enable the [Customer Portal](https://dashboard.stripe.com/test/settings/billing/portal) (cancellations, payment methods, invoices).

The flow: Pricing → Sign up (`?plan=pro` is preserved) → Stripe Checkout → back to `/dashboard/billing`. Stripe customers are only created at first checkout, so free users never touch Stripe.

**Adding a plan:** add it to `PLANS`, then set `STRIPE_PRICE_<ID>` (e.g. `STRIPE_PRICE_TEAM`) with `wrangler secret put` and in `.dev.vars`/`.dev.vars.example`. Run `bun --filter @fast/api cf-typegen` so the new secret is typed.

**Failed payments:** while Stripe retries a card (`past_due`), the user keeps access and the billing page asks them to update the card in the portal. When Stripe gives up, the subscription ends and they're back on Free. To change this grace period, edit `ENTITLED_SUBSCRIPTION_STATUSES` in `packages/shared/src/plans.ts`.

### Transactional email (Cloudflare Email Service)

Locally, the `EMAIL` binding is simulated: emails print to your terminal and Wrangler saves the rendered HTML under `apps/api/.wrangler/tmp/email/`.

For production:

1. Cloudflare dashboard → **Compute → Email Service → Email Sending → Onboard Domain**. The domain must use Cloudflare DNS; SPF/DKIM/DMARC records are added for you.
2. Set `EMAIL_FROM` in `apps/api/wrangler.jsonc` to an address on that domain (e.g. `hello@yourdomain.com`).
3. Sending to arbitrary recipients requires the **Workers Paid** plan (Email Sending is currently in beta).

Templates live in `apps/api/src/emails/index.ts`: verify email, reset password, and welcome (sent after verification or on Google sign-up).

### Admin dashboard

`/admin` shows sign-up and revenue numbers, a searchable user list, and basic operations: deactivate/reactivate a user (blocks sign-in and signs them out everywhere), sign out everywhere, and resend a verification email.

Access is limited to emails listed in `ADMIN_EMAILS` (comma-separated, in `apps/api/wrangler.jsonc` vars, or `.dev.vars` locally). The email must also be **verified**, so nobody can get in by registering an admin's address. Every `/api/admin/*` call is checked on the server; the page itself is only a shell. Admins can't be deactivated from the dashboard. Payment figures come from synced Stripe subscriptions and plan prices, not invoices.

### Credits, promo codes and referrals

- **Credits.** In `/admin`, "Credit" on a user's row adds or removes credit (with a required note). Every change is kept in the `credit` ledger. Credit reaches Stripe's customer balance, which Stripe applies to the next invoice, so it is used at checkout. A user without a Stripe customer yet is synced when they start checkout; if that sync fails, checkout fails instead of charging full price. Credit keeps applying to later invoices until it runs out.
- **Promo codes.** The "Promo codes" panel creates and deactivates Stripe promotion codes (percent or fixed amount, first payment / N months / forever, max uses, expiry). Customers enter them at Stripe Checkout.
- **Referrals.** Each user gets a link (`/signup?ref=CODE`) on the billing page. The new user gets credit when they redeem the code (verified email, no earlier subscription), and the referrer is paid on the new user's first non-zero invoice (`invoice.paid` webhook). Amounts live in `REFERRAL_REWARDS` in `packages/shared/src/credits.ts`; set both to 0 to turn referrals off.

### PostHog analytics

- **Client:** set `PUBLIC_POSTHOG_KEY` in `apps/web/.env` (and in your CI/Pages build env). Pageviews are automatic.
- **Server:** set `POSTHOG_KEY` in `apps/api/wrangler.jsonc` vars to the **same project key**. The API captures `user_signed_up` (with `method`), `subscription_started` and `subscription_canceled`, and identifies users.
- **Region:** set `site.analytics.posthogRegion` in `site.ts` (`"us"` or `"eu"`), and set `POSTHOG_HOST` in `apps/api/wrangler.jsonc` to match (`https://us.i.posthog.com` or `https://eu.i.posthog.com`). A mismatch silently drops server events.

**Identity, from first visit to customer.** Visitors are tracked anonymously from their first pageview, including their UTM source and referrer. On every sign-up and sign-in (email, Google, or the verification link), the API Worker reads PostHog's first-party `ph_<key>_posthog` cookie. That cookie reaches the Worker because `/api` is same-origin. If the visitor is still anonymous, the Worker sends `$identify` to merge that anonymous ID into the user ID, so the whole pre-signup journey joins their person profile. This happens server-side, so a slow or blocked script can't skip it. The dashboard then calls `identify()` so the browser keeps using the user ID, and sign-out calls `reset()` so the next person on that device starts fresh. Server events carry the browser's `$session_id`, so they appear in the same session as the clicks that caused them. The code is in `apps/api/src/lib/analytics.ts`.

Track your own events with `track("event_name", { ...props })` from `apps/web/src/lib/analytics.ts`, or `capture(env, {...})` in the API.

## Deploy to Cloudflare

Run these once per project (from the repo root unless noted):

```sh
bunx wrangler login

# 1. API Worker — the first deploy auto-provisions the D1 database and R2 bucket
bun --filter @fast/api deploy
bun --filter @fast/api db:migrate:remote

# 2. Secrets (repeat for each; GOOGLE_* / STRIPE_* can wait until you need them)
cd apps/api
bunx wrangler secret put BETTER_AUTH_SECRET    # openssl rand -base64 32
bunx wrangler secret put GOOGLE_CLIENT_ID
bunx wrangler secret put GOOGLE_CLIENT_SECRET
bunx wrangler secret put STRIPE_SECRET_KEY
bunx wrangler secret put STRIPE_WEBHOOK_SECRET
bunx wrangler secret put STRIPE_PRICE_PRO
cd ../..

# 3. Website (Pages project + Functions)
bunx wrangler pages project create fast-web --production-branch main   # or <name>-web after `bun run setup <name>`
bun --filter @fast/web deploy -- --branch main
```

Then, in the Cloudflare dashboard:

- **Pages → fast-web → Custom domains:** add your domain. It must match `site.url` and the API's `APP_URL`.
- Point Stripe webhooks and Google OAuth redirect URIs at that domain (see [Configuration](#configuration)).

After that, `bun run deploy` applies production D1 migrations, then ships the API and website in that order.

### Continuous deployment

`.github/workflows/ci.yml` typechecks, tests and builds every push and PR. Deployment is disabled until configured. Add these to your repo:

- Secrets: `CLOUDFLARE_API_TOKEN` (permissions: Workers Scripts, Pages, D1 and R2 edit) and `CLOUDFLARE_ACCOUNT_ID`
- Variable: `PUBLIC_POSTHOG_KEY` (optional)
- Variable: `CLOUDFLARE_DEPLOY_ENABLED` = `true` once the initial Cloudflare setup and secrets are complete. Pushes to `main` then migrate D1, deploy the API and deploy the website in that order.

## Project structure

```
apps/
  api/                    Cloudflare Worker (Hono)
    src/
      auth.ts             Better Auth config: providers, email hooks, Stripe plugin
      index.ts            Routes, rate limiting, cron cleanup
      routes/             /api/me, avatar upload, R2 files, plan-gated example
      middleware/auth.ts  withSession · requireAuth · requirePlan("pro")
      db/                 Drizzle schema (auth-schema.ts is generated)
      emails/             Transactional email templates
      lib/                email sender, PostHog capture, subscriptions
    migrations/           SQL migrations applied to D1
    auth.cli.ts           Entry point for the Better Auth CLI (schema generation)
  web/                    Astro static site (Cloudflare Pages)
    functions/            Pages Functions: /api proxy, PostHog proxy, dashboard guard
    public/               _headers (security/caching), _routes.json, favicon.svg
    src/
      config/             site.ts (SEO/nav) · landing.ts (copy)
      content/blog/       Markdown & MDX posts
      components/         UI, landing sections, auth, dashboard
      layouts/            Base (SEO head) · Marketing · Auth · Dashboard · Prose
      lib/                auth client, API client, session, billing, theme, toasts, OG images
      pages/              routes (+ generated og/*.png, icons, manifest, robots, rss)
packages/
  shared/                 brand, plans and API types shared by web + API
scripts/setup.ts          One-time local setup (Bun)
```

## Common tasks

**Add a page:** create `apps/web/src/pages/my-page.astro` using `MarketingLayout` (public) or `DashboardLayout` (signed-in, add a link in its `nav` array).

**Add an API endpoint:**

```ts
// apps/api/src/routes/projects.ts
export const projectRoutes = new Hono<AuthedEnv>()
  // Always give .use() a path ("/projects/*" also matches "/projects"): sub-apps
  // are mounted at "/", so path-less middleware would run on every later route.
  .use("/projects/*", withSession, requireAuth)
  .get("/projects", async (c) => c.json(await getDb(c.env.DB).select().from(project)))
  .post("/projects", requirePlan("pro"), async (c) => {
    /* Pro only — free users get a 402 */
  });
// then in src/index.ts: app.route("/", projectRoutes);
```

Call it from the browser with `api<T>("/projects")` (`apps/web/src/lib/api.ts`).

**Add a database table:** define it in `apps/api/src/db/schema.ts`, then `bun run db:generate && bun run db:migrate`.

**Add a Better Auth plugin** (2FA, organizations, magic links…): add it in `apps/api/src/auth.ts` (plus the client plugin in `apps/web/src/lib/auth-client.ts`), then `bun --filter @fast/api auth:generate && bun run db:generate`.

**Send an email:** add a template to `apps/api/src/emails/index.ts` and call `sendEmail(env, { to, ...myTemplate(data) })`.

**Write a blog post:** add `apps/web/src/content/blog/my-post.md` with `title`, `description`, `pubDate` and `tags` frontmatter. `draft: true` hides it from production builds. An OG image is generated automatically.

## Scripts

| Command                                    | What it does                                    |
| ------------------------------------------ | ----------------------------------------------- |
| `bun run setup [name]`                     | One-time local setup (env files, local DB)      |
| `bun run dev`                              | API (`:8787`) + website (`:4321`) with proxying |
| `bun run build`                            | Static build of the website                     |
| `bun run typecheck`                        | Typecheck workspaces and Pages Functions        |
| `bun test`                                 | Unit tests                                      |
| `bun run db:generate`                      | Create a migration from schema changes          |
| `bun run db:migrate`                       | Apply migrations locally                        |
| `bun --filter @fast/api db:migrate:remote` | Apply migrations to production D1               |
| `bun run deploy`                           | Migrate D1, deploy API, then website             |
| `bun run format`                           | Prettier (with Astro + Tailwind class sorting)  |

## Notes

- **Why Wrangler runs on Node:** `wrangler dev` refuses to run on the Bun runtime because of a Bun `fetch()` bug ([oven-sh/bun#39247](https://github.com/oven-sh/bun/issues/39247)). Scripts still go through `bun run`; only the Wrangler process uses Node. Everything else (Astro, Drizzle Kit, the Better Auth CLI, tests) runs on Bun.
- **TypeScript versions:** the API and shared package use TypeScript 7. The website pins TypeScript 6 because `astro check` doesn't support 7.0 yet.
- **Pages vs. Workers static assets:** Cloudflare now recommends Workers with static assets for new projects. Pages works fine here, and moving later is small: swap `pages_build_output_dir` for an `assets` block and port the three files in `functions/` into a tiny Worker.
- **Session hint:** the session cookie is `httpOnly`, so static pages keep a `localStorage` "signed in" hint to swap header buttons before first paint. The API remains the source of truth.
- **Preview deployments:** `*.pages.dev` preview builds call the **production** API through the same service binding. Better Auth also rejects their origin, since it only trusts `APP_URL`. Test on your production domain, or give previews their own API Worker.
- **Sessions** last 30 days and slide: an active user's session is extended (and its cookie refreshed) at most once a day.
- **Email verification** is encouraged (dashboard banner and checklist) but not required to sign in. Set `requireEmailVerification: true` in `apps/api/src/auth.ts` to enforce it.
- **Cookie consent:** not included. If you target the EU, add a consent banner before enabling analytics, or use PostHog's `cookieless_mode`. Note that cookieless mode has no anonymous-ID cookie for the API to link at sign-up.
