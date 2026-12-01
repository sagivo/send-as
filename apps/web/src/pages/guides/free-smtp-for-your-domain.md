---
layout: ../../layouts/GuideLayout.astro
title: Free SMTP and email-API providers for your own domain, compared
crumb: Free SMTP for your domain
description: Free tiers and the catches of Brevo, SMTP2GO, Mailjet, Mailgun, Resend, Postmark, SendGrid and Cloudflare Email Sending, dated, for sending as you@yourbiz.com.
parent:
  name: Guides
  path: /guides
published: December 1, 2026
updated: December 1, 2026
faqs:
  - q: "Is there a free SMTP server for my own domain?"
    a: "Several providers have free tiers that can send as your own verified domain, with daily or monthly caps: for example Brevo (300 a day), Mailjet (6,000 a month, 200 a day), Resend (3,000 a month, 100 a day) and SMTP2GO (1,000 a month), as of 2026-12-01. Limits change, so check each pricing page."
  - q: "Does SendGrid still have a free plan?"
    a: "Twilio retired SendGrid's free plans in 2025. New accounts get a 60-day trial of 100 emails a day, and sending stops afterwards unless you upgrade."
  - q: "Can these services send as a Yahoo or Gmail address?"
    a: "No. They are for domains you control and can authenticate. Yahoo and similar providers publish strict DMARC policies, so only their own servers can send as them."
---

You need an outbound server that is allowed to send as `you@yourbiz.com`. These providers have free tiers. All figures are from the providers' own pages **as of 2026-12-01**; pricing changes often, so confirm before relying on one.

## The table

| Provider                     | Free tier (checked 2026-12-01)                                                                          | Works in SendAs Bridge as…       | Catch                                                                                                |
| ---------------------------- | ------------------------------------------------------------------------------------------------------- | -------------------------------- | ---------------------------------------------------------------------------------------------------- |
| **Resend**                   | 3,000 emails a month, 100 a day, 3 domains                                                              | Direct (API key) or relay (SMTP) | Daily cap; verify your domain first                                                                  |
| **Brevo**                    | 300 emails a day ([Brevo's pages](https://www.brevo.com/free-smtp-server/))                             | Relay (SMTP key)                 | Daily cap; verify each sender; we couldn't check from Brevo whether free emails carry branding       |
| **Mailjet**                  | 6,000 a month, 200 a day                                                                                | Relay (API key + secret key)     | Daily cap; paid plans list “No Mailjet logo”, which suggests free emails may carry one               |
| **Mailgun**                  | 100 emails a day, 1 custom domain, 1 day of log retention                                               | Direct (API key) or relay (SMTP) | Small cap; single domain                                                                             |
| **SMTP2GO**                  | Up to 1,000 emails a month, no end date                                                                 | Relay (SMTP user)                | Sign-up needs a work-domain email (not Gmail/Yahoo) and SMS phone verification                       |
| **Postmark**                 | 100 emails a month, no overages, doesn't expire                                                         | Direct (server token) or relay   | New accounts can send only to your own verified domains until Postmark manually approves the account |
| **SendGrid**                 | No free plan: 60-day trial of 100 emails a day; sending stops afterwards unless you pay                 | Direct (API key) or relay        | Trial only                                                                                           |
| **Cloudflare Email Sending** | Beta; sends to verified destination addresses free; other recipients need Workers Paid                  | Not built in yet                 | Beta product; see our [Cloudflare guide](/guides/send-from-gmail-cloudflare-email-routing)           |
| **ImprovMX**                 | Free is **forwarding only** (no SMTP sends); paid plans add sending (Light $50/year, 750 sends a month) | Relay (paid)                     | The free plan can't send                                                                             |

Your host's own mailbox (cPanel, GoDaddy, Fastmail, Zoho…) can also send; see the [SMTP presets](/docs/smtp-presets).

## Catches that apply to all of them

- **They're built for transactional or marketing mail,** not people-to-people email. Expect to verify your domain, authenticate with SPF and DKIM, and follow the provider's acceptable-use policy. Using one as a personal mailbox relay may be outside what its terms intend; read them.
- **Link tracking and rewriting.** Some providers rewrite links or add open/click tracking by default. Turn it off for personal mail where you can.
- **Branding or footers** on free plans.
- **Shared IP addresses.** Your reputation is partly the neighbours'. Paid plans offer dedicated IPs.
- **Approval gates.** Postmark reviews new accounts; others may suspend new accounts that look like spam.
- **Quotas count recipients.** SendAs Bridge's default Sent copy is a BCC to your own Gmail, which may count as one more recipient with some providers. Check how yours counts, or choose [another copy mode](/guides/file-a-sent-copy-in-gmail).
- **Terms of service risk.** Providers can change limits or terms, and can close free accounts.

## Which should I pick?

| If you…                             | Look at                                                                 |
| ----------------------------------- | ----------------------------------------------------------------------- |
| Want the simplest setup, low volume | Resend or Mailgun with an API key (direct from the extension; no relay) |
| Send a handful of messages a day    | Brevo (300/day) or Mailjet (200/day)                                    |
| Have a hosting mailbox already      | That mailbox's SMTP through your [relay](/docs/relay)                   |
| Use Cloudflare Email Routing        | Any of the above; see the [Cloudflare guide](/help/cloudflare)          |

After setup, run **Check SPF / DKIM / DMARC** and send a test to an unaffiliated Gmail address.

## Sources

Checked 2026-12-01: [Resend pricing](https://resend.com/pricing) · [Brevo free SMTP](https://www.brevo.com/free-smtp-server/) · [Mailjet pricing](https://www.mailjet.com/pricing/) · [Mailgun pricing](https://www.mailgun.com/pricing/) · [SMTP2GO pricing](https://www.smtp2go.com/pricing/) · [Postmark pricing](https://postmarkapp.com/pricing) and [account approval](https://postmarkapp.com/support/article/1084-how-does-the-account-approval-process-work) · [Twilio: changes to SendGrid's free plans](https://www.twilio.com/en-us/changelog/sendgrid-free-plan) · [Cloudflare Email Service](https://developers.cloudflare.com/email-service/) · [ImprovMX pricing](https://improvmx.com/pricing/).
