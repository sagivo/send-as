---
layout: ../../layouts/GuideLayout.astro
title: Google Workspace with your domain, or SendAs Bridge?
crumb: Workspace vs SendAs Bridge
description: An honest comparison of moving to Google Workspace and keeping a free Gmail with SendAs Bridge for your custom domain, including when SendAs Bridge is not the right fit.
parent:
  name: Guides
  path: /guides
published: December 1, 2026
updated: December 1, 2026
faqs:
  - q: "How much does Google Workspace cost?"
    a: "Google Workspace Help lists Business Starter at $7 per user per month on the Annual/Fixed-Term plan and $8.40 on the Flexible plan, as of 2026-12-01. Check the pricing page for your region."
  - q: "Is SendAs Bridge a replacement for Workspace?"
    a: "No. It restores sending as your own address from a free Gmail in desktop browsers. It isn't a mailbox host and offers none of Workspace's admin, storage or support."
---

Google's own suggestion for businesses with a custom domain is Google Workspace (or a desktop client). If you control your domain, **Workspace is the most future-proof answer**. SendAs Bridge exists for people who want to keep a free Gmail and their current mail setup. This page helps you choose, including when it's the wrong tool.

## Side by side

|                                              | Google Workspace                                                                                                                                                                                                        | SendAs Bridge                                                                                                                                                                                                                |
| -------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Cost                                         | Business Starter: **$7/user/month** annual, **$8.40** flexible ([Google Workspace Help](https://knowledge.workspace.google.com/admin/billing/compare-flexible-and-annual-fixed-term-payment-plans), checked 2026-12-01) | SendAs Bridge is $5 per send-as address per month once billing opens (no charge during the beta; the code is open source); you may also pay an outbound provider (many have [free tiers](/guides/free-smtp-for-your-domain)) |
| Send as `you@yourbiz.com`                    | Yes, supported by Google                                                                                                                                                                                                | Yes, via your own provider, in desktop Chrome/Firefox                                                                                                                                                                        |
| Gmail mobile apps                            | Yes                                                                                                                                                                                                                     | **No**                                                                                                                                                                                                                       |
| Attachments                                  | Normal                                                                                                                                                                                                                  | Only through the extension's **Attach files** button (about 14 MB total)                                                                                                                                                     |
| Scheduled send, undo send, confidential mode | Yes                                                                                                                                                                                                                     | **No** for other addresses                                                                                                                                                                                                   |
| Who hosts your mailbox                       | Google                                                                                                                                                                                                                  | You keep your current host or forwarding                                                                                                                                                                                     |
| Admin, support, shared drives                | Yes                                                                                                                                                                                                                     | No                                                                                                                                                                                                                           |
| Depends on Gmail's page staying the same     | No                                                                                                                                                                                                                      | **Yes**; the extension steps aside if it breaks                                                                                                                                                                              |
| Setup                                        | Move/create mailboxes, update MX records                                                                                                                                                                                | About 5 minutes plus DNS checks                                                                                                                                                                                              |

## When Workspace is better

- You control the domain and will pay per user, and want one vendor and a supported setup.
- Several people share mail, or you need admin controls.
- **You use your phone first.** SendAs Bridge doesn't run in the Gmail mobile apps. You'd need a real IMAP mailbox and a mail app.
- You can't depend on a browser extension that Gmail could break.

## When SendAs Bridge fits

- You're one person or a micro business, happy with a free Gmail, already receiving by forwarding.
- Your host or provider already gives you SMTP or an API key, and you mainly send from a desktop browser.
- You want to understand and control where your mail goes: open source, no account, no server of ours in the path ([privacy model](/docs/privacy-model)).

## A caution worth repeating

Google's notice says third-party extensions that replicate “Send as” often need credentials or OAuth tokens, which can create security and privacy risks, and Google doesn't guarantee their safety. We agree you should weigh that. SendAs Bridge uses no Google permissions, keeps your keys encrypted in your browser, and publishes its source, but it can read what you type in Gmail's compose window to do its job. Read the [privacy model](/docs/privacy-model) and [limits](/docs/limits).

## Not the right fit if…

- You need Gmail on your phone as your main interface.
- You need Outlook.com/Hotmail sending ([not supported yet](/guides/outlook-hotmail-send-as)).
- You regularly send big attachments, scheduled or confidential messages.
- You can't spare an hour to set up DNS and test.

## Sources

Checked 2026-12-01: [Google's notice](https://support.google.com/mail/answer/17101213?hl=en) (recommends Workspace or a desktop client; cautions about extensions) · [Google Workspace Help: compare payment plans](https://knowledge.workspace.google.com/admin/billing/compare-flexible-and-annual-fixed-term-payment-plans).
