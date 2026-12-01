---
layout: ../../layouts/GuideLayout.astro
title: Which Gmail “Send mail as” aliases survive January 2027?
crumb: Which aliases survive
description: "A clear list of what Google removes in January 2027 and what keeps working: Gmail-to-Gmail aliases, Google Workspace addresses, forwarding, IMAP/POP access to Gmail and mail you already imported."
parent:
  name: Guides
  path: /guides
published: December 1, 2026
updated: December 1, 2026
faqs:
  - q: "Will my Google Workspace “Send as” aliases stop working?"
    a: "No. Google says Gmail-to-Gmail aliases and Google Workspace “Send as” functionality are not affected."
  - q: "Does mail forwarding to my Gmail stop?"
    a: "No. Google says forwarding from a third-party provider is independent of “Send as” and isn't affected."
  - q: "Do I lose mail I've already imported with POP?"
    a: "No. Google says messages already imported from a third-party account remain in your mailbox."
---

Short answer from [Google's notice](https://support.google.com/mail/answer/17101213?hl=en) (checked 2026-12-01). The removal starts in **January 2027**; from Q3 to Q4 2026 the features still work, but Gmail may restrict new configurations.

## Survives

| Thing                                                               | Status                                                                              |
| ------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| **Gmail-to-Gmail aliases** and **Google Workspace “Send as”**       | Not affected                                                                        |
| **Forwarding** from a third-party provider into Gmail               | Keeps working                                                                       |
| **IMAP, POP and the Gmail API** for accessing Gmail from other apps | Unchanged                                                                           |
| **Mail you already imported** from a third-party account            | Stays in your mailbox                                                               |
| **Third-party accounts in the Gmail mobile apps**                   | Access doesn't change (adding accounts there still works; POP on Android continues) |

## Doesn't survive

| Thing                                                                                              | Status in January 2027                               |
| -------------------------------------------------------------------------------------------------- | ---------------------------------------------------- |
| **“Send mail as” for non-Google addresses** (Hotmail, Yahoo, and custom domains on a regular host) | Removed, on the web and in the mobile apps           |
| **Gmailify**                                                                                       | Removed ([what to do](/guides/gmailify-replacement)) |
| **POP fetching** into Gmail                                                                        | Removed ([alternatives](/guides/pop3-alternative))   |
| **Adding or syncing third-party accounts** in Gmail on the web                                     | Already discontinued                                 |

Google's own text lists Hotmail and Yahoo as examples; custom-domain addresses hosted somewhere other than Google are third-party addresses too.

## What this means for you

- **Custom domain on Google Workspace:** nothing changes.
- **Custom domain on cPanel, GoDaddy, Cloudflare Email Routing and a free Gmail:** receiving (forwarding) keeps working; sending as that address from Gmail ends. See the [setup guide](/docs/setup) or [Workspace comparison](/guides/google-workspace-vs-sendasbridge).
- **A second Gmail address you own:** a Gmail-to-Gmail alias is unaffected.

## Before January

Keep your existing “Send mail as” entries until a replacement works. Test it first.

## Sources

Checked 2026-12-01: [Google: changes to Gmail's third-party account features](https://support.google.com/mail/answer/17101213?hl=en).
