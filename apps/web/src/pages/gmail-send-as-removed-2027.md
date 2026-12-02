---
layout: ../layouts/GuideLayout.astro
title: "Gmail “Send mail as” is being removed in January 2027: what to do"
crumb: Gmail send-as removal 2027
description: Google is ending “Send mail as” for non-Google addresses, Gmailify and POP fetching. Here is what changes, what doesn't, and your options for sending from your own domain.
published: December 1, 2026
updated: December 1, 2026
faqs:
  - q: "When does Gmail remove “Send mail as” for custom domains?"
    a: "Google's notice says Gmail will fully remove “Send as” for third-party accounts, Gmailify and POP in January 2027. Between Q3 and Q4 2026 the features still work, but Gmail may restrict new configurations."
  - q: "Will forwarding to Gmail still work?"
    a: "Yes. Google says forwarding mail from a third-party provider to Gmail still works, and IMAP and POP access to Gmail from external clients is unchanged."
  - q: "Are Google Workspace addresses affected?"
    a: "No. Gmail-to-Gmail aliases and Google Workspace addresses are not affected."
  - q: "How can I keep sending from my custom domain in Gmail?"
    a: "Options are moving the mailbox to Google Workspace, sending from your provider's own webmail or a desktop mail client, or using an open-source browser extension such as Send As that adds a From picker to Gmail and sends through your own email provider."
---

Google has announced that in **January 2027** Gmail will stop letting you send as an address that isn't a Google account. If you read mail in a free Gmail account but send as `you@yourbusiness.com` through your web host, that stops working. This page explains what changes and what your options are. It is based on [Google's help page on the change](https://support.google.com/mail/answer/17101213?hl=en).

## What Google is removing

According to Google's notice:

- **“Send mail as” for third-party accounts.** You can no longer send from non-Google addresses (Google's examples are Hotmail and Yahoo; custom-domain addresses on a regular host are non-Google addresses too) in Gmail on the web or in the mobile apps.
- **Gmailify**, which applied Gmail's spam protection and inbox organization to third-party accounts.
- **POP fetching**, where Gmail pulled mail from other accounts into your Gmail inbox.
- Adding or syncing third-party accounts in Gmail on the web is already discontinued. You can still add them in the Gmail mobile app.

## What is not changing

- **Forwarding** from your provider into Gmail still works.
- **IMAP and POP access to Gmail** from other apps (Outlook, Apple Mail) is unchanged.
- **Gmail mobile app access** to third-party accounts remains.
- **The Gmail API** is unchanged.
- **Google Workspace addresses** and **Gmail-to-Gmail aliases** are not affected.

## Timeline

| When             | What Google says                                                        |
| ---------------- | ----------------------------------------------------------------------- |
| Q3 2026          | Announcement and notice period begin; in-product notifications.         |
| Q3–Q4 2026       | Features still work, but Gmail may restrict new configurations.         |
| **January 2027** | “Send as” for third-party accounts, Gmailify and POP are fully removed. |

## Who is affected

Mostly solo owners and small businesses that did this: buy a domain, get mailboxes from a host (cPanel, GoDaddy, Namecheap and similar) or just forward the domain with a service like Cloudflare Email Routing, then use a free Gmail to read that mail and reply from the business address. Incoming mail keeps working. Replying _as_ the business address is what breaks.

## Don't delete your existing “Send mail as” yet

Google says the features keep working until January 2027, though from Q3 to Q4 2026 Gmail **may restrict new configurations**. Keep your current Gmail “Send mail as” entry (and any POP account) until a replacement has passed a real test, and don't keep `smtp.gmail.com` as the SMTP behind a Send-as entry. More detail in [which aliases survive](/guides/which-gmail-aliases-survive).

## Your options

| Option                            | Keeps Gmail's interface?         | Cost                                                                                | Trade-off                                                                                          |
| --------------------------------- | -------------------------------- | ----------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| Google Workspace with your domain | Yes                              | Paid per user                                                                       | Moves your mailbox to Google. Google's own suggestion for businesses. Best if you want one vendor. |
| Your provider's webmail or app    | No                               | Usually included                                                                    | Simple, but you read in Gmail and reply somewhere else. Easy to forget.                            |
| Desktop mail client (IMAP/SMTP)   | No                               | Free                                                                                | Google lists this as an alternative. A second inbox to manage.                                     |
| Forwarding plus **Send As**       | Yes (desktop Chrome and Firefox) | Open source; $10 per address a month once billing opens (no charge during the beta) | Browser extension; relies on Gmail's page, which can change; attachments aren't supported yet.     |

None of these is right for everyone. If you are happy to move to Workspace, that is the most future-proof choice. If you want to keep a free Gmail and your current host, read on.

## How Send As works

[Send As](/install) is an open-source (MIT) browser extension. **There is no account and no server of ours in the path.**

1. The extension adds a **From** picker to Gmail's compose, reply and forward windows. When you reply, it preselects the address the conversation was sent to.
2. When you send from your business address, the extension sends the message itself. Either **directly to your email provider's HTTPS API** (Resend, Postmark, SendGrid or Mailgun, with your own API key), or, for SMTP-only hosts such as cPanel and GoDaddy, to a tiny [relay you deploy to your own Cloudflare account](/docs/relay) that sends it over SMTP.
3. A copy lands in Gmail: the message is also BCC'd to your Gmail address and a [one-time filter](/docs/gmail-filter) files it under a label. No Google permission is needed.
4. Incoming mail is untouched: you keep forwarding to Gmail as you do now.

Setup takes about five minutes and includes a check of your domain's **SPF, DKIM and DMARC** records from your browser. Credentials are stored in your browser, encrypted with a passphrase you choose. See the [privacy model](/docs/privacy-model) for exactly what is stored where, and the setup guides for [cPanel](/help/cpanel), [GoDaddy](/help/godaddy) or [Cloudflare](/help/cloudflare).

Because it works by adding to Gmail's page rather than through a Google API, Gmail changing its page can break it. The Gmail-facing code is kept in one small module so it can be fixed quickly, and when it can't find what it needs it steps aside and Gmail sends normally.

## Related guides

[Which aliases survive](/guides/which-gmail-aliases-survive) · [Gmailify replacement](/guides/gmailify-replacement) · [POP3 alternative](/guides/pop3-alternative) · [Custom domain without Workspace](/guides/custom-domain-email-without-workspace) · [Workspace vs Send As](/guides/google-workspace-vs-sendas) · [Free SMTP providers](/guides/free-smtp-for-your-domain) · [Yahoo](/guides/send-as-yahoo-from-gmail) · [Outlook/Hotmail](/guides/outlook-hotmail-send-as) · [Keeping a Sent copy](/guides/file-a-sent-copy-in-gmail) · [All guides](/guides) · [Limits](/docs/limits)

## A checklist before January

1. Confirm that incoming forwarding to your Gmail works today.
2. Find out how your address can send: an email API key (Resend, Postmark, SendGrid, Mailgun) or your SMTP login (our [guides](/help) show where).
3. Check your domain's SPF, DKIM and DMARC. Sending from your own server only gets delivered reliably if these are right.
4. Decide how to get a copy of sent mail into Gmail.
5. Test with a message to another address you own before relying on it.

## More answers from the blog

- **Understand the change:** [Will Gmail Send As stop working? 10 quick answers](/blog/will-gmail-send-as-stop-working-faq) · [Check if your Gmail uses Send mail as or POP](/blog/check-if-gmail-uses-send-mail-as-or-pop) · [What you lose when Gmailify ends](/blog/gmailify-ending-what-you-lose)
- **Plan your move:** [A dated checklist before January](/blog/before-gmail-send-as-ends-checklist) · [Gmail Send As alternatives compared](/blog/gmail-send-as-alternatives-2027) · [Do you need Google Workspace?](/blog/do-you-need-google-workspace-for-custom-domain-email)
- **Fix delivery:** [SPF, DKIM and DMARC explained](/blog/spf-dkim-dmarc-explained-for-gmail-senders) · [Emails from your domain going to spam](/blog/custom-domain-emails-going-to-spam)
- Browse every [topic in the blog](/blog).
