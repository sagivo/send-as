---
title: "Introducing SendAs Bridge: keep sending as you@yourbiz.com from Gmail"
description: "Google ends Gmail's “Send mail as” for non-Google addresses in January 2027. SendAs Bridge puts a From picker back in Gmail and sends through your own SMTP server."
pubDate: 2026-12-01
tags: ["Announcements", "Product"]
---

For years, a small business could run on a simple setup: buy a domain, get `you@yourbiz.com` from a web host, forward it to a free Gmail account, and use Gmail's **Send mail as** to reply from the business address. One inbox, a professional address, no monthly fee.

In January 2027 [Google is removing](https://support.google.com/mail/answer/17101213?hl=en) “Send as” for non-Google addresses, along with Gmailify and POP fetching. Forwarding into Gmail keeps working. Sending as your own address does not.

## What we built

**SendAs Bridge** puts the missing half back, and it's built so that we are never in the path.

1. **A browser extension** (Chrome and Firefox) adds a **From** picker to Gmail's compose, reply and forward windows. It preselects the address a conversation was originally sent to.
2. **The extension sends the message itself.** Either directly to your email provider's HTTPS API with your own key (Resend, Postmark, SendGrid, Mailgun), or, for SMTP-only hosts like cPanel and GoDaddy, through a tiny relay Worker that you deploy to **your own Cloudflare account** with one button.
3. **A copy lands in Gmail** by BCC and a one-time filter you create, with no Google permission.
4. **Incoming mail** keeps working through normal forwarding. We don't touch it.

Setup takes about five minutes. The extension checks your domain's **SPF, DKIM and DMARC** from your browser and tells you what to fix.

## Why it works this way

- **No backend, no accounts.** There is no SendAs Bridge server, so there's nothing of ours to breach, rate-limit or shut down. The site you're reading is static.
- **No Google permissions.** Using Gmail's API to file a copy in Sent needs a restricted scope and an annual security assessment. We skipped it: the extension works on Gmail's page in your browser instead, and the BCC-and-filter copy needs no permission.
- **Credentials stay with you.** API keys are stored in your browser, encrypted with a passphrase you choose. Relay credentials are secrets on your own Worker.
- **Open source (MIT).** The extension and the relay are in [the repository](https://github.com/sagivo/sendas-bridge), so you can read and build them yourself.

## What it can't do yet

We'd rather tell you now:

- **Attachments** aren't supported yet (planned).
- **Mobile:** the Gmail apps don't run extensions, so it's desktop Chrome and Firefox only.
- **Gmail can change its page.** There is no official API for adding to compose, so a Gmail update can break the integration. The Gmail-facing code lives in one small module so it can be fixed quickly, and when it can't find what it needs the extension steps aside and Gmail sends normally.
- **Not in the stores yet.** The Chrome Web Store and Firefox Add-ons listings aren't live; for now you [install from GitHub](/install).

## Try it

It's free and open source. A paid licence ($5 per address a month, or $15 for a team of up to five) is something we're considering, but it isn't live, and nothing can be purchased today. Start with the guide for your host: [cPanel](/help/cpanel), [GoDaddy](/help/godaddy) or [Cloudflare](/help/cloudflare), or read [what exactly is changing in Gmail](/gmail-send-as-removed-2027).
