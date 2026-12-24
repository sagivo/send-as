# Send As

> Keep sending from `you@yourbiz.com` in Gmail after Google removes "Send mail as" (January 2027). Open source (MIT). The default is the optional Send As relay ($10 per address per month); or send through your own provider or relay and **nothing goes through us.**

In January 2027 Google removes Gmail's "Send mail as" for addresses it doesn't host, plus Gmail's POP fetching and Gmailify ([Google's notice](https://support.google.com/mail/answer/17101213?hl=en)). Forwarding into Gmail keeps working, so reading is fine. Send As brings back the sending half:

- a **browser extension** (Chrome MV3 + Firefox) that adds a **From** picker to Gmail's compose window,
- which sends straight from your browser to **your own provider** (an HTTPS email API such as Resend, Postmark, SendGrid or Mailgun), or through a tiny **relay Worker you deploy to your own Cloudflare account** for SMTP-only hosts (cPanel, GoDaddy…),
- and keeps a copy in Gmail (BCC + a one-time filter, or IMAP into Sent through your own relay).

With the Send As relay, setup happens on the website (`/app`): sign in with Google (identity only), choose the addresses (and their names), pay, then verify each domain (domains are registered with our provider only after payment), then install the extension and log in. Every later visit opens the account dashboard: addresses (buy one more, or remove one, which keeps working until the next renewal with no refund), DNS per domain, and billing (renewal date and card, with Stripe's portal for invoices, card and cancelling; the number of addresses is changed only on the dashboard). The extension only does what has to be local: the Gmail compose integration, the login and the passphrase vault. Self-hosting needs no account and no request to us. There is no Gmail API and no Gmail scope (so no OAuth verification or security assessment).

| Part                               | What it is                                                                           |
| ---------------------------------- | ------------------------------------------------------------------------------------ |
| [`apps/extension`](apps/extension) | The extension: Gmail adapter, From picker, send pipeline, passphrase vault, setup UI |
| [`apps/relay`](apps/relay)         | The user-owned SMTP relay (Cloudflare Worker, stateless, no logs)                    |
| [`apps/web`](apps/web)             | Static website on Cloudflare Pages: landing, docs, help pages, account page (`/app`) |
| [`apps/hosted`](apps/hosted)       | The Send As relay API: accounts, addresses, domains, Stripe billing, sending         |
| [`store/`](store)                  | Chrome Web Store + Firefox Add-ons listings, permission text, privacy policy         |
| [`PLAN.md`](PLAN.md)               | Architecture, scope/CASA decision, 30-day plan, risks, blockers                      |

## Quick start

**Prerequisites:** [Bun](https://bun.sh) 1.4+ and Node.js 22+ (Wrangler runs on Node).

```sh
bun install
bun run setup            # creates env files, builds the extension
bun run dev              # website :4321 · relay :8788 · licence :8789 · hosted :8790 · extension rebuilds on change
```

Load the extension:

- **Chrome / Edge:** `chrome://extensions` → Developer mode → **Load unpacked** → `apps/extension/dist/chrome`
- **Firefox:** `about:debugging#/runtime/this-firefox` → **Load Temporary Add-on** → `apps/extension/dist/firefox/manifest.json`

The settings page opens on first install: create a passphrase, add an address (it must pass **Test & save**), **Send test email**, run the **SPF/DKIM/DMARC check**, then open Gmail.

## Using it

1. **Pick a transport.** Resend, Postmark, SendGrid, Mailgun: paste an API key (needs a verified sending domain at the provider). Anything else (cPanel, GoDaddy, Fastmail, Brevo…): deploy the relay.
2. **Relay:** click [Deploy to Cloudflare](https://deploy.workers.cloudflare.com/?url=https://github.com/sagivo/send-as/tree/main/apps/relay), fill in the secrets (`RELAY_SECRET`, `SMTP_*`, `ALLOWED_FROM`), then paste the Worker's URL and `RELAY_SECRET` into the extension. Details in [`apps/relay/README.md`](apps/relay/README.md).
3. **Gmail copy:** the default adds your Gmail as an envelope-only BCC; create the one-time filter the extension shows you. Optional: IMAP APPEND via your relay with a Gmail app password.
4. **Write in Gmail.** Choose the address in **From**. Replies preselect the address the conversation was sent to. "Send with Gmail instead" is always one click away.

Attachments: use the **Attach files** button in the Send As bar (about 14 MB total). Files added with Gmail's own paperclip, and pasted images, can't be read, so the extension refuses and offers "Send with Gmail instead". Replies read the original's Message-ID from Gmail's "Show original" to stay threaded (and warn if they can't). Not supported: Gmail mobile apps, scheduled send, undo send, Outlook.com/Hotmail (needs Microsoft OAuth).

## Pricing and billing

**$10 per send-as address per month, for as many addresses as you need.** One price: no free tier, no team plan. **Billing is not live**: nothing is charged and every feature works without a licence during the beta (`BILLING_LIVE = false` in `apps/extension/src/core/licence.ts`). The code is MIT; the licence pays for the store-built extension, updates and support.

- A licence is a small signed token (`sab1.…`, ECDSA P-256) that says how many addresses are paid for and until when. The extension verifies it **offline**; it holds no email address or mail data. Settings has a **Billing and licence** card.
- Stripe is modelled as **one** recurring per-unit price with **quantity = number of addresses**, an adjustable-quantity Payment Link and two Customer Portal configurations (licence keys may change the quantity; the Send As relay's portal can't, since its addresses are managed on `/app`). `bun scripts/stripe-setup.ts` prints the plan (dry run) and, with `STRIPE_SECRET_KEY=sk_test_… --apply`, creates it in test mode. It refuses live keys unless `--live`.
- `bun scripts/licence.ts keygen | issue | verify` makes the signing key (keep the private key **outside** the repo) and issues keys. Going live checklist and the open decision on key delivery/renewal: `PLAN.md` §6.

## Commands

| Command                           | What it does                                                                                                                                                                        |
| --------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `bun run setup`                   | One-time local setup (env files, extension build)                                                                                                                                   |
| `bun run dev`                     | Website, relay and extension watcher                                                                                                                                                |
| `bun run typecheck`               | Typecheck every workspace                                                                                                                                                           |
| `bun test`                        | Unit tests (extension, relay)                                                                                                                                                       |
| `bun run test:e2e`                | Browser E2E: the real extension in Chromium (Playwright) against a Gmail compose fixture, mock providers and an SMTP sink. First time: `cd e2e && bunx playwright install chromium` |
| `bun scripts/check-links.ts`      | Link check of the built site (`--external` also requests external links)                                                                                                            |
| `bun scripts/live-relay-check.ts` | Real send through a running relay to a throwaway Ethereal inbox, then verifies it over IMAP (From header, threading, Sent copy)                                                     |
| `bun run build`                   | Build the website and the extension (`apps/extension/dist/{chrome,firefox}`)                                                                                                        |
| `bun run package:extension`       | Store zips + AMO source zip in `apps/extension/dist/`                                                                                                                               |
| `bun run deploy`                  | Build and deploy the website to Cloudflare Pages                                                                                                                                    |
| `bun run format`                  | Prettier                                                                                                                                                                            |

Run `typecheck`, `test` and `build` before opening a PR; CI does the same.

## Deploying

- **Website:** `wrangler login`, `bunx wrangler pages project create send-as --production-branch main`, then `bun run deploy`. The production domain is `getsendas.com` (`site.url` in `apps/web/src/config/site.ts`, `DOCS_URL` in `apps/extension/src/core/presets.ts`); `www` is 301-redirected to it by `apps/web/functions/_middleware.ts`. The `send-as` Pages project is also git-connected to `main`. Optional CI deploy: set `CLOUDFLARE_API_TOKEN`/`CLOUDFLARE_ACCOUNT_ID` secrets and the `CLOUDFLARE_DEPLOY_ENABLED=true` variable.
- **Extension:** `bun run package:extension`, then follow [`store/README.md`](store/README.md). Tag `vX.Y.Z` to attach the zips to a GitHub Release (see `.github/workflows/release.yml`).
- **Relay:** each user deploys their own (button above). We never host one.

## One-click DNS rollout (in progress)

The account page can send people to their DNS host with MX, SPF and DKIM filled in for approval ([Domain Connect](https://www.domainconnect.org)). The relay checks each host's template support first and falls back to manual setup if unavailable.

Cloudflare's version 1 template covers three records. When Resend also requests `rsend` → `send.forge.rmta.net`, the account page offers those three for approval and shows a second step to add the CNAME manually with proxying off (DNS only). Other unexpected records keep the entire setup manual.

1. **Merged** in [#3832](https://github.com/Domain-Connect/Templates/pull/3832). Check [Cloudflare template support](https://api.cloudflare.com/client/v4/dns/domainconnect/v2/domainTemplates/providers/getsendas.com/services/email): HTTP 404 means onboarding is pending; HTTP 200 means supported.
2. **Email Cloudflare** (once, after the merge): to domain-connect@cloudflare.com, subject "Domain Connect template onboarding: getsendas.com.email", with the [template link](https://github.com/Domain-Connect/Templates/blob/master/getsendas.com.email.json), the TXT name `_dcpubkeyv1.getsendas.com`, the logo `https://getsendas.com/favicon.svg`, and "no A, AAAA or CNAME records, so no proxy default". Then check your inbox daily for their reply. GoDaddy and IONOS usually import merged templates by themselves.
3. **Turn it on** once Cloudflare confirms the template is live: `cd apps/hosted && bunx wrangler secret put DOMAIN_CONNECT_PRIVATE_KEY < <private key PEM>` (the key made by `bun scripts/domain-connect-key.ts`; its public half is already published at `_dcpubkeyv1.getsendas.com`). Then approve the records on one Cloudflare-hosted domain and confirm the panel flips to verified.
4. **Delete this section** and keep the notes in `CLAUDE.md` ("One-click DNS").

## Security and privacy

See the website's [privacy model](apps/web/src/pages/docs/privacy-model.md) and [`store/PRIVACY.md`](store/PRIVACY.md). Report vulnerabilities privately through GitHub's "Report a vulnerability" on this repository.

## Notes

- **Gmail's DOM is a moving target.** All of it is behind `apps/extension/src/gmail/` (selectors + `ComposeHandle`). If the extension reports "Gmail's layout changed" in its popup, fix `selectors.ts` and the fixture in `apps/extension/test/fixtures/`. Selectors haven't been validated against a live Gmail session by the authors' automation; test in a real account before releasing.
- **Web app** pins TypeScript 6 (`astro check` doesn't support 7.0); the other workspaces use TypeScript 7.
- **Wrangler runs on Node** (`wrangler dev` fails under the Bun runtime): scripts call plain `wrangler`. If `node` isn't on PATH, `bun run` quietly runs Wrangler on Bun and every request gets a 503, so `bun run dev` finds a real Node itself (PATH, nvm, volta, fnm, Homebrew) and stops with an error if there isn't one. Astro and tests run on Bun.
- Started from the [fast-starter](https://github.com/sagivo/fast-starter) template; its auth/billing/API pieces were removed because this product keeps no server-side state.

## License

[MIT](LICENSE)
