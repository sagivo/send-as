---
layout: ../../layouts/GuideLayout.astro
title: "Gmailify is ending in January 2027: what replaces it"
crumb: Gmailify replacement
description: Google is discontinuing Gmailify in January 2027. What it did, what keeps working afterwards, and the honest options for reading and sending mail from a non-Google address.
parent:
  name: Guides
  path: /guides
published: December 1, 2026
updated: December 1, 2026
faqs:
  - q: "When does Gmailify end?"
    a: "Google's notice says Gmail will fully remove Gmailify, third-party “Send as” and POP fetching in January 2027. Before then the features keep working, but Gmail may restrict new configurations."
  - q: "Is there a direct replacement for Gmailify?"
    a: "No. Gmailify applied Gmail's spam protection and inbox organization to a third-party account. Nothing replaces that exact feature. The practical substitute is forwarding the other address into your Gmail, which Google confirms keeps working."
  - q: "Does SendAs Bridge replace Gmailify?"
    a: "No. SendAs Bridge only restores sending from a custom-domain address inside Gmail. It doesn't fetch or filter your incoming mail."
---

**Gmailify** linked a non-Google account (Yahoo, Outlook.com, a custom domain) to Gmail so that Gmail's spam protection and inbox organization applied to it. Google says it is discontinued in **January 2027**, together with third-party “Send as” and POP fetching. This guide covers what you lose, what you keep, and what to do instead. Nothing here replaces Gmailify itself, and we won't pretend otherwise.

## What changes and what doesn't

Everything below is from [Google's notice](https://support.google.com/mail/answer/17101213?hl=en) (checked 2026-12-01).

| Gone in January 2027                                                              | Not changing                                          |
| --------------------------------------------------------------------------------- | ----------------------------------------------------- |
| Gmailify (Gmail's spam protection and organization for other accounts)            | Forwarding from your provider to your Gmail address   |
| POP fetching of third-party mail into Gmail                                       | IMAP, POP and API access _to Gmail_ from other apps   |
| “Send as” from third-party addresses in Gmail on the web and mobile               | Gmail-to-Gmail aliases and Google Workspace “Send as” |
| Adding or syncing third-party accounts in Gmail on the web (already discontinued) | Mail you already imported stays in your mailbox       |
|                                                                                   | Adding third-party accounts in the Gmail mobile app   |

## Your options

| If you want to…                         | Do this                                                                                                                                             | Catch                                                                                                |
| --------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| Keep reading everything in Gmail        | Turn on **auto-forwarding** at the other provider and let it land in your Gmail                                                                     | Not every provider offers it free: see the [POP alternative guide](/guides/pop3-alternative)         |
| Keep Gmail's spam handling on that mail | Forward into Gmail: it is then ordinary incoming mail. Add a filter for the forwarded address with “Never send it to Spam” if good mail gets caught | There's no Gmailify-style “link”; forwarded mail can look different to spam filters                  |
| Send as your custom-domain address      | Use a browser extension such as [SendAs Bridge](/install), or move to [Google Workspace](/guides/google-workspace-vs-sendasbridge)                  | Extensions depend on Gmail's page; Workspace costs per user                                          |
| Send as Yahoo, Outlook.com or iCloud    | Send from that provider's own site or app                                                                                                           | See [Yahoo](/guides/send-as-yahoo-from-gmail) and [Outlook/Hotmail](/guides/outlook-hotmail-send-as) |
| Use Gmail's interface for everything    | The Gmail mobile app keeps third-party accounts, per Google                                                                                         | Mobile only                                                                                          |

## What SendAs Bridge does, and what it doesn't

[SendAs Bridge](/gmail-send-as-removed-2027) is a free, open-source browser extension that restores **sending** as a custom-domain address from Gmail on the desktop web. It does not fetch mail, filter spam or touch your inbox. Keep your forwarding as it is and add the extension for the sending half. Read its [limits](/docs/limits) before relying on it.

## Don't switch anything off yet

Google says the features still work through the end of 2026. Keep your existing Gmail “Send mail as” entries and any POP accounts until the replacement works, and do a real test first (send to an address at a different provider and check it arrives).

## Sources

Checked 2026-12-01: [Google: changes to Gmail's third-party account features](https://support.google.com/mail/answer/17101213?hl=en).
