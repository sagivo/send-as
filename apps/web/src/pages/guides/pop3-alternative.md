---
layout: ../../layouts/GuideLayout.astro
title: "Gmail POP3 fetching is ending: alternatives for reading other accounts"
crumb: POP3 alternative
description: Gmail stops fetching third-party mail with POP in January 2027. Forwarding, IMAP clients and the mobile app are the alternatives, and not every provider still offers free forwarding.
parent:
  name: Guides
  path: /guides
published: December 1, 2026
updated: December 1, 2026
faqs:
  - q: "What replaces POP fetching in Gmail?"
    a: "Forwarding from the other provider into your Gmail address, which Google says keeps working, or reading that account in the provider's own app, a desktop mail client over IMAP, or the Gmail mobile app."
  - q: "Do free Yahoo accounts still have automatic forwarding?"
    a: "Yahoo's help says automatic forwarding requires Yahoo Mail Plus, so free accounts generally don't have it. Check your own account's settings."
  - q: "Does mail I already imported disappear?"
    a: "No. Google says messages you've already imported from a third-party account remain in your mailbox."
---

“Check mail from other accounts” (POP fetching) is one of the three features Google removes in **January 2027**. After that Gmail on the web no longer pulls mail from other providers. This guide lists what to use instead and which providers make that easy. Source for the change: [Google's notice](https://support.google.com/mail/answer/17101213?hl=en) (checked 2026-12-01).

## What still works, according to Google

- **Forwarding** from the other provider to your Gmail address ("independent of Gmail's Send as feature and does not affect it").
- **Mail already imported** stays in your Gmail mailbox.
- **The Gmail mobile apps** keep supporting third-party accounts (and Google says POP in the Android app continues).
- **IMAP/POP/API access to Gmail** from other apps is unchanged.

## Options

| Option                           | How it works                                                    | Good for                          | Catch                                 |
| -------------------------------- | --------------------------------------------------------------- | --------------------------------- | ------------------------------------- |
| **Provider forwarding to Gmail** | The provider copies each incoming message to your Gmail address | Custom domains, hosting mailboxes | Depends on the provider (table below) |
| Provider's own site or app       | Read and reply there                                            | Yahoo, Outlook.com, iCloud        | Two inboxes                           |
| Desktop mail client over IMAP    | Outlook, Thunderbird or Apple Mail connect to both              | People who want one window        | Not Gmail's web interface             |
| Gmail mobile app                 | Keeps third-party accounts, per Google                          | Phone-first users                 | Mobile only; the web changes          |

## Does your provider still forward?

| Provider                                    | Auto-forwarding to Gmail                                                                                                                                                     |
| ------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Your own domain on cPanel/GoDaddy           | Yes: create a forwarder ([cPanel](/help/cpanel), [GoDaddy](/help/godaddy)).                                                                                                  |
| Custom domain with Cloudflare Email Routing | Yes, forward-only: it receives and forwards but cannot send ([guide](/help/cloudflare)).                                                                                     |
| ImprovMX                                    | The free plan is forwarding (1 domain, 25 aliases, 500 forwarded emails a day per its pricing page). Sending by SMTP needs a paid plan.                                      |
| Yahoo Mail                                  | Yahoo's help says forwarding needs **Yahoo Mail Plus** ("Upgrade to Yahoo Mail Plus to use the email forwarding feature"); it may not be offered in every account.           |
| AOL Mail                                    | We couldn't confirm AOL's current forwarding support from AOL's own pages. Look for a Forwarding setting in your AOL settings; if there isn't one, assume you don't have it. |
| Outlook.com / iCloud                        | Check the provider's own settings; we haven't verified current forwarding options.                                                                                           |

Where forwarding isn't available, the realistic choices are the provider's app, an IMAP desktop client, or the mobile Gmail app.

## Sending is a separate problem

Forwarding solves reading. Replying _as_ the other address was also done through Gmail and also ends. For a custom domain, [SendAs Bridge](/gmail-send-as-removed-2027) restores that. For Yahoo, Outlook.com or iCloud, see the [Yahoo guide](/guides/send-as-yahoo-from-gmail) and [Outlook/Hotmail guide](/guides/outlook-hotmail-send-as).

## Sources

Checked 2026-12-01: [Google: third-party account changes](https://support.google.com/mail/answer/17101213?hl=en) · [Yahoo: enable automatic forwarding](https://help.yahoo.com/kb/SLN29133.html) · [ImprovMX pricing](https://improvmx.com/pricing/) · [Cloudflare Email Routing](https://developers.cloudflare.com/email-routing/).
