# Firefox Add-ons (AMO) listing

**Name:** SendAs Bridge
**Add-on id:** `sendas-bridge@sagivo.github.io` (permanent once published)
**Categories:** Email & Communication (primary), Privacy & Security
**License:** MIT
**Minimum Firefox:** 128 (Manifest V3 event page, optional host permissions)

## Summary (max 250 characters)

Keep sending from you@yourbiz.com in Gmail after Google removes "Send mail as". Adds a From picker to compose and sends through your own provider or your own relay. Open source, no server, no tracking.

## Description

(Use the "Detailed description" from `chrome-listing.md`, with Firefox's formatting: plain paragraphs and `•` bullets.)

## Pricing disclosure

$5 per send-as address per month, unlimited addresses. **Billing is not live**; every feature works without a licence during the beta. A future licence is a signed key verified offline in the extension (no network request, no personal data).

## Data collection (manifest `data_collection_permissions`)

`required: ["none"]`: the add-on collects and transmits no data to the developer.

## Notes to reviewers

**Source code:** the uploaded `sendas-bridge-source-<version>.zip` contains `extension/` with all sources. The shipped code is bundled (not minified) by `bun build`. To reproduce:

```sh
# Requires Bun >= 1.4 (https://bun.sh)
cd extension
bun install
bun run build        # produces dist/firefox/ (the uploaded add-on)
```

See `extension/BUILD.md` in the source zip.

**What it does:** content script on `https://mail.google.com/*` adds a From picker to compose; when a non-default address is selected it intercepts Send, reads the draft from the compose DOM and POSTs it to the user's own relay (a Worker in the user's Cloudflare account) or to the user's chosen provider API (Resend, Postmark, SendGrid, Mailgun). Host permissions for those services are optional and requested one origin at a time from the settings page. No remote code, no `eval`, no analytics.

**Network requests:** only to the service the user configured and, for the optional DNS check, `https://cloudflare-dns.com/dns-query` (SPF/DKIM/DMARC lookups for the user's own domain).

**Testing:** see "Test instructions for reviewers" in `chrome-listing.md`. A working test configuration can be supplied on request.
