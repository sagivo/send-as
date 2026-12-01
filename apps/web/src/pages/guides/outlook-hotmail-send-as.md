---
layout: ../../layouts/GuideLayout.astro
title: Outlook.com and Hotmail with Gmail after January 2027
crumb: Outlook / Hotmail
description: Gmail stops sending as Outlook.com and Hotmail addresses in January 2027, and Microsoft requires OAuth for third-party sign-in. What works, what SendAs Bridge can't do yet, and your options.
parent:
  name: Guides
  path: /guides
published: December 1, 2026
updated: December 1, 2026
faqs:
  - q: "Does SendAs Bridge support Outlook.com or Hotmail?"
    a: "Not yet. Microsoft requires modern authentication (OAuth) for third-party access to Outlook.com, which needs a Microsoft app registration and a sign-in flow we haven't built. It's planned for later."
  - q: "Can I use my Outlook.com password with an app?"
    a: "Microsoft's support page lists September 16, 2024 as the date Basic Authentication stopped working for Outlook accounts. Use apps that support Microsoft's modern authentication."
---

This is the guide where we say plainly: **SendAs Bridge doesn't support Outlook.com or Hotmail today.** Here's why, and what to do instead.

## What's changing

Google's [notice](https://support.google.com/mail/answer/17101213?hl=en) lists Hotmail among the third-party addresses Gmail can no longer send as after **January 2027** (checked 2026-12-01). Separately, Microsoft moved consumer Outlook.com access to **modern authentication**: its support article lists September 16, 2024 as the date Basic Authentication was no longer available to access Outlook accounts, and says apps need OAuth. A plain password (or an app password) typed into a third-party app is no longer the route.

## Why SendAs Bridge can't do it yet

Sending as an Outlook.com address means signing in with Microsoft's OAuth, which needs us (or you) to register an application with Microsoft and the extension to run a sign-in flow. We haven't built that. It's on the roadmap, not in the product. Any tool claiming Outlook.com sending with only a password should be examined carefully.

## Your options

| Option                                    | How                                                                                                                             | Catch                                                     |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------- |
| **Outlook on the web or the Outlook app** | Send from Outlook itself                                                                                                        | Two inboxes                                               |
| **A client that supports modern auth**    | Outlook desktop, or other clients with Microsoft sign-in                                                                        | Not Gmail's web interface                                 |
| **Forward Outlook.com into Gmail**        | Set forwarding in Outlook.com's settings (check Microsoft's current options)                                                    | Reading only; you still can't reply _as_ Outlook in Gmail |
| **Gmail mobile app**                      | Google says third-party accounts keep working there                                                                             | Mobile only                                               |
| **Move to a custom domain**               | Give people `you@yourbiz.com`, forward it to Gmail and send with [SendAs Bridge](/guides/custom-domain-email-without-workspace) | A domain costs money; you must tell contacts              |

A Microsoft 365 **business** mailbox (for example bought through GoDaddy) is different: it's SMTP-capable if your admin allows SMTP AUTH. See the [GoDaddy guide](/help/godaddy).

## Sources

Checked 2026-12-01: [Google's notice](https://support.google.com/mail/answer/17101213?hl=en) · [Microsoft: Modern authentication needed to continue syncing Outlook email in non-Microsoft apps](https://support.microsoft.com/en-us/support/known-issues/modern-authentication-methods-now-needed-to-continue-syncing-outlook-email-in-non-microsoft-email-ap).
