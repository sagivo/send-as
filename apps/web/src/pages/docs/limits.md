---
layout: ../../layouts/GuideLayout.astro
title: Limits and known gaps
crumb: Limits
description: "What SendAs Bridge can't do yet or doesn't do: attachments, recipients, provider quotas, scheduled and undo send, mobile apps, Outlook.com, Proton, inline images, threading and Gmail layout changes."
parent:
  name: Docs
  path: /docs
published: December 1, 2026
updated: December 1, 2026
faqs:
  - q: "Does SendAs Bridge work in the Gmail mobile app?"
    a: "No. It's a desktop browser extension (Chrome and Firefox). Gmail's mobile apps have no extensions."
  - q: "How big can attachments be?"
    a: "About 14 MB in total, and only files added with the extension's own Attach files button. Gmail's paperclip attachments can't be read, so a message that has them is refused with a Send with Gmail instead button."
---

We would rather you know the gaps before you rely on this. Everything here is true of the current beta. If you hit a limit that matters to you, [Google Workspace](/guides/google-workspace-vs-sendasbridge) or your provider's own app may be the better choice.

## Where it works

|                                              | Supported                                                                                                                                                                                                                |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Desktop Chrome and Firefox, Gmail on the web | Yes                                                                                                                                                                                                                      |
| Gmail mobile apps (Android, iPhone, iPad)    | **No**: apps have no extensions                                                                                                                                                                                          |
| Safari                                       | No                                                                                                                                                                                                                       |
| Outlook.com / Hotmail addresses              | **No, planned**: Microsoft requires OAuth, which isn't built ([why](/guides/outlook-hotmail-send-as))                                                                                                                    |
| Proton Mail                                  | **No**: Proton connects to other mail apps through its [Bridge app](https://proton.me/support/protonmail-bridge-install), a desktop client add-on that you install on your own computer, so a cloud relay can't reach it |
| Yahoo, AOL, iCloud, GMX                      | Only through their own SMTP, with an app password, via your relay ([presets](/docs/smtp-presets))                                                                                                                        |

## Messages

| Limit                                            | Detail                                                                                                                                                                                                                                                                                        |
| ------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Attachments**                                  | About **14 MB in total**, and only via the extension's own **Attach files** button in the compose bar. Gmail's own paperclip attachments can't be read by the extension, so if they're present the send is refused with a **Send with Gmail instead** button rather than sending without them |
| **Pasted and inline images**                     | Not supported yet; the send is refused with the same fallback                                                                                                                                                                                                                                 |
| **Recipients**                                   | 50 per message (To + Cc + Bcc)                                                                                                                                                                                                                                                                |
| **Provider quotas**                              | Your provider's own daily or monthly limits apply ([free tiers](/guides/free-smtp-for-your-domain)). The BCC copy to your Gmail can count as one more recipient with some providers                                                                                                           |
| **Scheduled send, undo send, confidential mode** | Not available when sending as another address. Gmail's own features only work when Gmail sends                                                                                                                                                                                                |
| **Threading**                                    | The extension tries to keep replies in the same conversation by reading the original message's ID through Gmail's **Show original** in your own session. If it can't read it, it still sends and warns that the reply **may start a new thread** for recipients                               |
| **Sent folder**                                  | Not automatic. The default is a BCC plus a Gmail filter; real **Sent Mail** needs an IMAP app password ([compare](/guides/file-a-sent-copy-in-gmail))                                                                                                                                         |
| **Formatting**                                   | Rich text from Gmail's compose is sent as HTML with a plain-text alternative                                                                                                                                                                                                                  |

## Setup and delivery

- **Ports:** your relay uses 465 (SSL/TLS) or 587 / 2465 / 2525. **Port 25 doesn't work** on Cloudflare Workers.
- **STARTTLS:** if you choose `starttls` and the server doesn't offer it, the relay stops **before** sending your password.
- **App passwords, not main passwords.** Gmail app passwords may be unavailable with security-key-only 2-Step Verification, on work or school accounts, or with Advanced Protection ([Google](https://support.google.com/accounts/answer/185833?hl=en)).
- **Deliverability is yours.** Mail leaves from your own provider with your own DNS. The built-in check covers SPF, DKIM and DMARC; it can't see everything. Verify with a test to an unrelated Gmail and **Show original**.
- **Don't delete your Gmail “Send mail as” entries** until the replacement works. Google says the feature still works until January 2027, though it may restrict new configurations.

## It's an extension on Gmail's page

Gmail has no official extension API for compose, so SendAs Bridge works by reading and adding to Gmail's page in your browser. Google can change that page at any time. When the extension can't find what it needs it **stops hooking in and Gmail sends normally**, and its popup shows **“Gmail's layout changed”** with what it couldn't find. A fix then needs an update, which is a store review away. The Gmail-facing code is kept in one small module to make that quick. Google's own [notice](https://support.google.com/mail/answer/17101213?hl=en) cautions that extensions imitating “Send as” carry security and privacy risks: read the [privacy model](/docs/privacy-model).

## Not built in yet

Amazon SES, Fastmail JMAP, Microsoft Graph and Cloudflare Email Sending as direct providers; Outlook.com sign-in; mobile; and any licence or billing. See the [roadmap in the repository](https://github.com/sagivo/sendas-bridge/blob/main/PLAN.md).
