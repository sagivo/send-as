---
title: "Resend vs Postmark vs SendGrid vs Mailgun for Gmail"
description: "Resend vs Postmark vs SendGrid vs Mailgun for sending as your own address from Gmail: what Send As supports, free-tier limits (dated) and how to choose."
pubDate: 2026-12-01
tags: ["Setup"]
faqs:
  - q: "Which email API providers does Send As support directly?"
    a: "Resend, Postmark, SendGrid and Mailgun. The extension calls their HTTPS APIs from your browser with your own key, so no relay is needed. Other providers can be used through your own SMTP relay instead."
  - q: "Do I need a relay if I use Resend or Postmark?"
    a: "No. For the four supported API providers the extension sends directly from your browser to the provider's API. A relay is only needed for hosts that offer SMTP only, such as cPanel or GoDaddy mailboxes."
  - q: "What do I need to verify before sending as my own domain?"
    a: "You add your domain at the provider and publish the DNS records it shows, usually DKIM plus an SPF or return-path record. Only when the provider marks the domain as verified will it send as your address."
  - q: "Can I use these providers to send as a Gmail or Yahoo address?"
    a: "No. They send as domains you control and can authenticate. Yahoo and similar providers publish strict DMARC policies, so only their own servers can send as them."
related: ["what-is-an-smtp-relay", "spf-dkim-dmarc-explained-for-gmail-senders", "hosted-relay-vs-manual-setup"]
---

Send As can talk straight to four email API providers: Resend, Postmark, SendGrid and Mailgun. You paste an API key, the extension calls the provider from your browser, and no relay is involved. Pick the one whose free tier and approval rules fit how much you send; they all work the same way from Gmail's compose window.

This comparison is for people who lose Gmail's "Send mail as" in January 2027 ([Google's notice](https://support.google.com/mail/answer/17101213?hl=en)) and want to keep sending as `you@yourbiz.com`.

## How do the four providers work with Send As?

You create a provider account, verify your domain, create a key and add it in the extension. The extension asks your browser for permission to that one provider's website and tests the connection before saving.

| Provider | Verify your domain at           | Key to create                               | Extra fields in Send As              |
| -------- | ------------------------------- | ------------------------------------------- | ------------------------------------ |
| Resend   | Domains, Add domain             | API key with sending access for that domain | None                                 |
| Postmark | Sender Signatures, Add domain   | The Server API token                        | None                                 |
| SendGrid | Settings, Sender Authentication | Restricted key with Mail Send only          | None                                 |
| Mailgun  | Sending, Domains, Add domain    | A private API key                           | Sending domain and region (US or EU) |

Create the narrowest key your provider allows (send only), never an account-wide admin key. The full walk-through is in the [manual setup guide](/docs/manual).

## What do the free tiers look like?

Figures are from our [free SMTP guide](/guides/free-smtp-for-your-domain), taken from the providers' own pages (checked 2026-12-01). They change often, so confirm on the provider's pricing page.

| Provider | Free tier (checked 2026-12-01)                                                            | Catch                                                                                                |
| -------- | ----------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| Resend   | 3,000 emails a month, 100 a day, 3 domains                                                | Daily cap; verify your domain first                                                                  |
| Postmark | 100 emails a month, no overages, doesn't expire                                           | New accounts can send only to your own verified domains until Postmark manually approves the account |
| SendGrid | No free plan: a 60-day trial of 100 emails a day; sending stops afterwards unless you pay | Trial only                                                                                           |
| Mailgun  | 100 emails a day, 1 custom domain, 1 day of log retention                                 | Small cap; single domain                                                                             |

## Resend vs Postmark vs SendGrid vs Mailgun: which should you pick?

There is no best choice, only a fit. Use these as starting points.

| If you...                                               | Look at                                          |
| ------------------------------------------------------- | ------------------------------------------------ |
| Want the simplest setup and send a few messages a day   | Resend or Mailgun, going by the tiers above      |
| Send very little and want something that doesn't expire | Postmark's tier, after account approval          |
| Already pay for one of them for your app                | The same provider, with a separate send-only key |
| Need more than a trial allowance for free               | Not SendGrid, since it has no free plan          |

Two practical notes. First, an account that looks like spam can be suspended or held for review by any provider, so use a real domain and real contact details. Second, if you send to many people each day, a daily cap can bite faster than you expect.

## What catches apply to all of them?

- **They are built for transactional or marketing mail,** not person-to-person email. Read each provider's acceptable-use terms before using one for everyday replies.
- **Link tracking and branding.** Some rewrite links or add tracking by default. Turn it off for personal mail where you can.
- **Shared IP addresses.** Your reputation is partly the neighbours'; paid plans offer dedicated IPs.
- **Quotas count recipients.** The default Sent copy is a BCC to your own Gmail, which can count as one more recipient with some providers. See [the Sent copy guide](/guides/file-a-sent-copy-in-gmail) for other modes.
- **Terms can change.** Providers can alter limits or close free accounts.

## Do the DNS records matter?

Yes. Without SPF and DKIM for your domain, Gmail and others may spam-folder or reject your mail. Publish exactly what your provider shows, keep a single SPF record per domain, and merge includes rather than adding a second one. After setup, run **Check SPF / DKIM / DMARC** in the extension, then send a test to an unrelated Gmail address and check **Show original**. Our post on [SPF, DKIM and DMARC for Gmail senders](/blog/spf-dkim-dmarc-explained-for-gmail-senders) explains the three records.

## What if you only have a hosting mailbox?

Providers like cPanel or GoDaddy mailboxes speak SMTP, which a browser can't open. For those you run [a relay](/blog/what-is-an-smtp-relay) ([your own](/docs/relay), or the hosted one). The [SMTP presets](/docs/smtp-presets) list known-good settings for many hosts.

## Where does the key go?

Into the extension's passphrase vault, encrypted in your browser, and only to your provider's API afterward. We don't see it unless you choose the hosted relay, where you don't need a provider key at all; compare in [hosted vs manual](/blog/hosted-relay-vs-manual-setup).

## How do I test before I rely on it?

1. Add the address in the extension and use **Test & save**; it only saves if the provider connection passes.
2. Run **Check SPF / DKIM / DMARC** on the address.
3. Send a real message to a Gmail address you don't own the domain for.
4. Open it, choose **Show original**, and confirm SPF, DKIM and DMARC show as passing. Our guide to [reading Show original](/blog/read-gmail-show-original-spf-dkim-dmarc) explains the fields.
5. Only then remove your old Gmail "Send mail as" entry, if you are going to.

If something fails, the cause is almost always a DNS record that hasn't propagated or a second SPF record.

## What to do next

Choose a provider from the tables, then follow [the setup guide](/docs/setup) or the [manual route A](/docs/manual). Install the extension first: from [Firefox Add-ons](https://addons.mozilla.org/firefox/addon/send-as/), or in Chrome [from GitHub](/install) (the Chrome Web Store listing isn't live yet).
