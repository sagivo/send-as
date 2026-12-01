---
title: "Gmail send-as shutdown timeline: what changes in January 2027"
description: "A plain-English timeline of Google's removal of Gmail “Send mail as” for non-Google addresses, Gmailify and POP, what keeps working, and what to do before the cut-off."
pubDate: 2026-12-02
tags: ["Gmail change 2027"]
related:
  ["gmail-send-mail-as-ending-january-2027", "before-gmail-send-as-ends-checklist", "gmail-send-as-alternatives-2027"]
---

Google's help page on the change is short, so here is what it says, in order, and what it means if you use a custom-domain address in Gmail. Source: [Google's notice](https://support.google.com/mail/answer/17101213?hl=en).

## The timeline

| When             | What happens                                                                                    |
| ---------------- | ----------------------------------------------------------------------------------------------- |
| Q3 2026          | Announcement and notice period begin. Affected users get an in-product notification.            |
| Q3–Q4 2026       | The features still work, but Gmail may restrict **new** configurations. Google urges migrating. |
| **January 2027** | “Send as” for third-party accounts, Gmailify and POP fetching are fully removed.                |

Adding or syncing third-party accounts on the web is already discontinued (you can still add them in the Gmail mobile app). If you can't add a new custom address today, that's why. Existing setups keep working until January.

## What goes away

- **Send mail as** with non-Google addresses, in Gmail on the web and in the mobile apps.
- **Gmailify** (Gmail's spam protection and organization for other providers' accounts).
- **POP fetching**, where Gmail pulls mail from another account.

## What stays

- **Forwarding** from another provider into Gmail.
- **IMAP and POP access to Gmail** from clients like Outlook or Apple Mail.
- **The Gmail API.**
- **Google Workspace addresses** and **Gmail-to-Gmail aliases.**
- Third-party accounts in the **Gmail mobile app**.

## What Google suggests

Send from your provider's own site or app, use a desktop mail client with IMAP/SMTP, use the Gmail mobile app for third-party accounts, or for a business move to Google Workspace with a custom domain.

## If you want to keep Gmail's interface

That leaves one gap: replying as `you@yourbiz.com` while reading in a free Gmail. You can [move to Workspace](/gmail-send-as-removed-2027), live with two inboxes, or use a free, open-source extension like [Send As](/blog/introducing-send-as) that adds a From picker in Gmail and sends through your own email provider.

## Do this before January

1. Check that your forwarding into Gmail works.
2. Find out how your address can send: an email API key or your SMTP login. See our guides for [cPanel](/help/cpanel), [GoDaddy](/help/godaddy) and [Cloudflare](/help/cloudflare).
3. Check SPF, DKIM and DMARC for your domain. Reliable delivery depends on them whichever option you pick.
4. Pick your replacement and test it a few weeks early, not on the first of the month.
