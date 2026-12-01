---
layout: ../../layouts/GuideLayout.astro
title: Send as a Yahoo address from Gmail after January 2027
crumb: Yahoo from Gmail
description: Gmail will stop sending as @yahoo.com in January 2027. Why a random SMTP service can't take over, what works instead, and Yahoo's forwarding limits.
parent:
  name: Guides
  path: /guides
published: December 1, 2026
updated: December 1, 2026
faqs:
  - q: "Can I still send as my Yahoo address from Gmail after January 2027?"
    a: "No. Google's notice names Yahoo and Hotmail addresses as examples of third-party accounts Gmail can no longer send as. Send from Yahoo's own site or app, or use a mail client that connects to Yahoo with IMAP/SMTP."
  - q: "Can an email provider like Mailgun or Brevo send as @yahoo.com?"
    a: "Not reliably. Yahoo publishes a DMARC policy of p=reject, so mail claiming to be from yahoo.com that isn't sent by Yahoo's servers is rejected by receivers that honor it."
  - q: "Can free Yahoo accounts forward mail to Gmail?"
    a: "Yahoo's help says automatic forwarding requires Yahoo Mail Plus. If the option isn't in your settings, it isn't available."
---

Google's notice uses Yahoo and Hotmail as its examples: after **January 2027** you can't send as a Yahoo address from Gmail. This guide explains what's left. SendAs Bridge's main use is custom domains, but its relay can send through Yahoo's own SMTP server, with caveats below.

## Why you can't just swap in another SMTP service

Yahoo and similar consumer providers publish strict anti-spoofing policies. We looked up the DMARC records on 2026-12-01:

| Domain              | DMARC policy (DNS, checked 2026-12-01) |
| ------------------- | -------------------------------------- |
| `yahoo.com`         | `p=reject`                             |
| `aol.com`           | `p=reject`                             |
| `icloud.com`        | `p=quarantine`                         |
| `gmx.net`, `web.de` | `p=quarantine`                         |

With `p=reject`, a message that says it's from `@yahoo.com` but is sent by Mailgun, Brevo, Resend or any other service is rejected by receivers that enforce DMARC. Only **Yahoo's own servers** can send as your Yahoo address. So the sending path has to go through Yahoo.

## Your options

| Option                               | How                                                                            | Catch                 |
| ------------------------------------ | ------------------------------------------------------------------------------ | --------------------- |
| **Yahoo's website or app**           | Send from mail.yahoo.com or the Yahoo Mail app                                 | Two inboxes           |
| **Desktop mail client**              | Outlook, Thunderbird or Apple Mail with Yahoo's IMAP/SMTP and an app password  | Not Gmail's interface |
| **Gmail mobile app**                 | Google says third-party accounts keep working there                            | Mobile only           |
| **SendAs Bridge via your own relay** | Deploy the [relay](/docs/relay) with Yahoo's SMTP settings and an app password | See below             |

## Using Yahoo's SMTP through your own relay

Yahoo's server settings page lists `smtp.mail.yahoo.com`, port **465** or 587, SSL required, with your full email address as the username. Create a Yahoo **app password** and use it as the password instead of your normal one. Details in the [SMTP presets](/docs/smtp-presets#consumer-mailboxes).

Caveats we can't remove:

- Yahoo may treat logins from an unfamiliar network (a Cloudflare data centre) with suspicion. If Yahoo blocks it, the only fix is to send from Yahoo itself.
- Yahoo's own sending limits apply.
- Without Yahoo auto-forwarding you still need a way to read Yahoo mail in Gmail. See below.

## Reading Yahoo mail in Gmail after the change

POP fetching ends, so Gmail on the web stops pulling Yahoo mail. Yahoo's help says **automatic forwarding requires Yahoo Mail Plus** ("Upgrade to Yahoo Mail Plus to use the email forwarding feature"), so free accounts generally can't forward. Without forwarding, read Yahoo in Yahoo's app, a desktop client, or the Gmail mobile app. If you're moving to a custom domain instead, see [custom domain without Workspace](/guides/custom-domain-email-without-workspace).

## Sources

Checked 2026-12-01: [Google's notice](https://support.google.com/mail/answer/17101213?hl=en) · [Yahoo: server settings](https://help.yahoo.com/kb/SLN4075.html) · [Yahoo: enable automatic forwarding](https://help.yahoo.com/kb/SLN29133.html) · DMARC records from public DNS (`dig TXT _dmarc.<domain>`).
