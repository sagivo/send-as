# Store submission package

Everything needed to submit SendAs Bridge to the **Chrome Web Store** and **Firefox Add-ons (AMO)**. Nothing here has been submitted: both stores need an account and credentials that only the owner can provide (see "What you need to provide").

## Build the upload files

```sh
bun install
bun run package:extension      # → apps/extension/dist/
#   sendas-bridge-chrome-<version>.zip      upload to the Chrome Web Store
#   sendas-bridge-firefox-<version>.zip     upload to AMO
#   sendas-bridge-source-<version>.zip      AMO "source code" upload (bundled, un-minified code)
```

Bump the version in `apps/extension/package.json` for every submission (both stores reject a repeated version).

## Contents

| File                                           | Use                                                                     |
| ---------------------------------------------- | ----------------------------------------------------------------------- |
| [chrome-listing.md](chrome-listing.md)         | Store listing text, single-purpose statement, privacy-practices answers |
| [firefox-listing.md](firefox-listing.md)       | AMO listing text, reviewer notes (build steps, how to test)             |
| [permissions.md](permissions.md)               | Justification for every permission (paste into both stores' forms)      |
| [PRIVACY.md](PRIVACY.md)                       | Privacy policy (also published at `/privacy` on the website)            |
| [screenshots/README.md](screenshots/README.md) | Required screenshot sizes and the shots to capture (placeholders)       |

## What you need to provide (blockers, not done by the agent)

**Chrome Web Store**

1. A Chrome Web Store developer account (one-time **US$5** registration fee) and 2-step verification on the Google account.
2. The privacy policy URL: use `https://<site>/privacy` (the site is deployed; a real contact mailbox is still needed, see below).
3. Screenshots (1280×800) and, optionally, a 440×280 promo tile. See `screenshots/README.md`.
4. For automated publishing later: an OAuth client + refresh token for the Chrome Web Store API, then `chrome-webstore-upload-cli` (`CHROME_EXTENSION_ID`, `CHROME_CLIENT_ID`, `CHROME_CLIENT_SECRET`, `CHROME_REFRESH_TOKEN`). The first submission is done by hand in the dashboard (it creates the item and its id).

**Firefox Add-ons**

1. A free AMO developer account (<https://addons.mozilla.org/developers/>).
2. API credentials (`WEB_EXT_API_KEY` = JWT issuer, `WEB_EXT_API_SECRET`) from <https://addons.mozilla.org/developers/addon/api/key/> to publish with `web-ext sign --channel=listed` / the AMO API.
3. Confirm or change the add-on id in `apps/extension/manifest.ts` (`sendas-bridge@sagivo.github.io`). It is **permanent** after the first upload.

**Paid licence (when billing opens):** both stores require paid features to be disclosed in the listing (done in the listing text). The Chrome Web Store no longer sells extensions, so payment runs through Stripe, outside the store (see `PLAN.md` §6).

**For both**

- A real support contact. The site and policy currently use the placeholder `support@sendasbridge.com`, whose domain isn't bought yet. Either buy the domain and create the mailbox, or switch to a GitHub issues link.
- Review timelines are outside our control; extensions with host access to `mail.google.com` can be reviewed more slowly. The permission justifications are written to pre-empt the usual questions.
