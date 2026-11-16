# CLAUDE.md

Product starter: Astro 7 static site on Cloudflare Pages (`apps/web`) + Hono API Worker (`apps/api`) + shared config (`packages/shared`). See README.md for setup, configuration and deployment.

## Commands

- `bun run dev` — API on :8787 + web on :4321 (Astro proxies `/api` to the Worker). Open :4321.
- `bun run typecheck` · `bun test` · `bun run build` — run all three before calling work done.
- `bun run db:generate` then `bun run db:migrate` — after editing `apps/api/src/db/schema.ts`.
- `bun --filter @fast/api auth:generate` — after adding/changing Better Auth plugins (regenerates `auth-schema.ts`; never edit that file by hand).
- `bun run format` — Prettier (Astro + Tailwind class sorting).

## Runtime rules

- Bun is the package manager and script runner. Use `bun add`, `bun run`, `bunx` — never npm/pnpm/yarn.
- Wrangler must run on Node: call it as plain `wrangler` inside package scripts, never `bun --bun wrangler` (`wrangler dev` fails under the Bun runtime).
- Astro, Drizzle Kit and the Better Auth CLI run with `bun --bun`. The Better Auth CLI bin is `better-auth` (not `auth`, which collides with a Bun subcommand).
- The web app pins TypeScript 6 (`astro check` doesn't support 7.0); the API and shared package use TypeScript 7.

## Architecture conventions

- **One origin.** The browser calls relative `/api/*` only. In production `apps/web/functions/api/[[path]].ts` forwards to the Worker over a service binding; in dev the Vite proxy does. Never hardcode API hosts or add CORS.
- **Shared config.** Brand → `packages/shared/src/brand.ts`. Plans → `packages/shared/src/plans.ts`, where a plan `id` maps to the `STRIPE_PRICE_<ID>` secret. API response types → `packages/shared/src/types.ts`.
- **Copy & SEO.** Landing copy → `apps/web/src/config/landing.ts`. Site, nav and noindex paths → `apps/web/src/config/site.ts`. Every page goes through `BaseLayout` (title, description, canonical, OG, JSON-LD); pass `noindex` for private pages and add them to `NOINDEX_PATHS`.
- **API endpoints.** Hono sub-apps in `apps/api/src/routes/`, mounted in `src/index.ts`. Protect them with `.use("/prefix/*", withSession, requireAuth)`. Always pass a path: a path-less `.use()` on a sub-app mounted at `/` leaks onto every later `/api` route. Gate paid features with `requirePlan("pro")`, which returns 402 (the UI turns that into an upsell). Errors are `{ error: string }`.
- **Database.** Drizzle + D1. Get a client with `getDb(c.env.DB)`, and use `db.batch([...])` for independent queries (one round trip). Keep migrations additive (CI migrates before deploying). Add indexes for every column you filter on; for Better Auth tables, use a custom migration (`bunx drizzle-kit generate --custom`).
- **Billing state.** Paid access comes from `ENTITLED_SUBSCRIPTION_STATUSES` (active, trialing, past_due). Use `getEffectivePlan()` or `/api/me`'s `plan`; never re-derive it.
- **Auth.** Better Auth with `basePath: /api/auth`. Browser code uses `authClient` + `unwrap()` from `apps/web/src/lib/auth-client.ts`. Server code uses `getAuth(env)`. Redirect targets must go through `safeRedirect()`.
- **Dashboard pages** are static shells. Load user data with `await requireMe()` (it redirects to sign-in on 401 and shares one `/api/me` request across scripts), then `renderMe(me)` fills `[data-me]`, `[data-me-avatar]` and `[data-show-plan]`.
- **Client JS.** Vanilla TypeScript in Astro `<script>` tags; no UI framework. Forms use `onSubmit()` from `lib/forms.ts` (spinner + inline errors). After a successful submit, leave the page with `navigate(url)`, not `location.href`; it keeps the button busy so the form can't be submitted twice. Feedback goes through `toast()`, or `flash()` across redirects. Pages can come back from the back/forward cache, so don't assume a script runs again on Back. `lib/forms.ts` already resets busy buttons on `pageshow`.
- **Global scripts stay tiny.** BaseLayout's script runs on every marketing page. Import only dependency-free modules there (`auth-hint.ts`, `theme.ts`, `toast.ts`), never `session.ts` or `auth-client.ts`, which pull in the Better Auth client.
- **Emails.** Templates in `apps/api/src/emails/index.ts` return `{ subject, html, text }`. Escape user input. Send inside `waitUntil` via the auth `background()` helper or `sendEmail()`.
- **Analytics.** PostHog. Browser events use `track()` from `apps/web/src/lib/analytics.ts`. Server events use `capture(env, …)` with the user ID as `distinctId`, sent in the background. Prefer server events for anything that must not be lost (sign-ups, payments). The anonymous-to-user merge happens in the API when a session is created (`identify()` in `apps/api/src/lib/analytics.ts`, hooked in `auth.ts`). It relies on the PostHog cookie reaching `/api`, which is one more reason to stay single-origin. Any new sign-out path must call `resetAnalytics()`.

## Design system

- Use the semantic color tokens (`bg-background`, `text-muted-foreground`, `bg-primary`, `text-brand`, `bg-brand-2` for gradients and glows, `border`, `bg-accent`, `text-success/warning/danger`, `bg-danger-solid`…). Don't use raw palette colors, so light/dark and rebranding keep working. The only exceptions are purely illustrative bits: rating stars, window-chrome dots and sample avatars. Text token pairs meet WCAG AA; check contrast if you change them. On colored panels, keep text at `/90` opacity or more.
- Component classes (in `global.css`): `btn btn-primary|btn-secondary|btn-ghost|btn-danger`, `btn-sm|btn-lg|btn-icon`, `input`, `label`, `card`, `badge`, `alert alert-*`, `link`, `eyebrow`, `container-page`, `prose-custom`. They're in the components layer: override them with utilities, and never put variants on them (`sm:btn` won't work).
- Icons: `<Icon name="PascalCaseLucideName" />` (inlined at build time). Brand logos: `<BrandIcon name="google|github|x" />`.
- Touch first: component classes are 44px tall with 16px inputs (no iOS zoom), and they compact only under `pointer-fine:` (mouse or trackpad), never `sm:`. Give new tap targets ≥ 44px the same way (`min-h-11 pointer-fine:min-h-0`). Fixed bars need safe-area insets. Test at 390px wide in both themes.
- Forms: put requirements in visible hints (`<PasswordInput hint="…">`), not placeholders.
- Astro 7's compiler rejects invalid HTML nesting (e.g. `<div>` in `<p>` or `<ol>`) and unclosed tags.
