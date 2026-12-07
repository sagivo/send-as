---
title: "Reply From cPanel or GoDaddy Email in Gmail After 2027"
description: "Reply from your cPanel or GoDaddy email in Gmail after January 2027: what stops, what keeps working, and your options in order, with SMTP settings to use."
pubDate: 2026-12-01
tags: ["Setup", "Gmail change 2027"]
faqs:
  - q: "Will I still receive my GoDaddy or cPanel email in Gmail?"
    a: "If you receive it by forwarding to Gmail, yes: Google says forwarding from a third-party provider is unchanged. If you receive it by Gmail fetching your mailbox over POP, that feature ends in January 2027 and you should switch to forwarding."
  - q: "Can I still send as my hosted email address from Gmail?"
    a: "Not with Gmail's own Send mail as for non-Google addresses, which ends in January 2027. You can send from your host's webmail, a desktop mail app, or a tool that adds a From picker to Gmail using your host's SMTP details."
  - q: "What SMTP server does GoDaddy Workspace Email use?"
    a: "Our docs list smtpout.secureserver.net on port 465 with SSL/TLS, or 587, using the full email address and mailbox password. GoDaddy has other platforms, so confirm in GoDaddy's email client settings page for your plan."
  - q: "Where do I find cPanel SMTP settings?"
    a: "In cPanel open Email, then Email Accounts, find the mailbox and choose Connect Devices. Use the Secure SSL/TLS Settings, usually port 465, with the full email address and mailbox password, not your cPanel login."
related: ["use-your-hosts-webmail-instead-of-gmail", "forward-custom-domain-email-to-gmail", "what-is-an-smtp-relay"]
---

After January 2027 you can no longer reply as your cPanel or GoDaddy address using Gmail's built-in Send mail as, but forwarding into Gmail keeps working. Your options are your host's webmail, a desktop mail app, or a tool that restores a From picker in Gmail using your host's SMTP server. Pick one before the change lands.

[Google's notice](https://support.google.com/mail/answer/17101213?hl=en) says that from January 2027 Send as for third-party accounts, Gmailify and POP fetching are removed, while forwarding into Gmail, IMAP access to Gmail and Workspace addresses are unchanged. Before then, Gmail may restrict new setups. Already-imported mail stays.

## What stops and what continues for hosted mailboxes?

|                                                         | After January 2027 |
| ------------------------------------------------------- | ------------------ |
| Gmail's Send mail as for your cPanel or GoDaddy address | Stops              |
| Gmail fetching your mailbox via POP                     | Stops              |
| Host forwards your mail to a Gmail address              | Continues          |
| Mail already imported into Gmail                        | Stays              |
| Your mailbox, webmail and mail apps at the host         | Unaffected         |

If you rely on POP fetching, switch to forwarding now; the [forwarding guide](/blog/forward-custom-domain-email-to-gmail) shows how, and our [POP3 alternative guide](/guides/pop3-alternative) covers the options.

## What are my options, in order?

1. **Use your host's webmail.** Simplest and free: log in to the webmail your host provides and reply from there. You lose the single Gmail inbox for sending, but nothing breaks. See [use your host's webmail instead of Gmail](/blog/use-your-hosts-webmail-instead-of-gmail).
2. **Use a desktop or mobile mail app.** Add both accounts to Thunderbird or Apple Mail. Google says IMAP, POP and API access to Gmail from such apps is unchanged, and third-party accounts in the Gmail mobile app are unchanged.
3. **Use a tool that keeps the Gmail From picker on desktop.** Send As is one: a Chrome and Firefox extension that sends through your host's SMTP via a small relay in your own Cloudflare account. It is open source and on [Firefox Add-ons](https://addons.mozilla.org/firefox/addon/send-as/); it isn't in the Chrome Web Store yet, so in Chrome you [install it from GitHub](/install). Desktop only. Billing is not live and there is no charge during beta.
4. **Move to Google Workspace.** Workspace addresses keep Send as. See [Google Workspace vs Send As](/guides/google-workspace-vs-sendas).

## What SMTP settings do I use?

Verified on 2026-12-01 in our [SMTP presets](/docs/smtp-presets). Provider settings change, so check your host if something fails.

| Setting           | GoDaddy Workspace Email                          | cPanel hosting                                                           |
| ----------------- | ------------------------------------------------ | ------------------------------------------------------------------------ |
| Host              | `smtpout.secureserver.net`                       | Shown in Connect Devices (often `mail.yourbiz.com` or the server's name) |
| Port and security | 465 with `tls` (587 with `starttls` also listed) | 465 with `tls` (587 with `starttls` if that is all your host offers)     |
| Username          | Full email address                               | Full email address                                                       |
| Password          | Mailbox password                                 | Mailbox password, not your cPanel login                                  |

Microsoft 365 bought through GoDaddy uses `smtp.office365.com` on 587 with `starttls`, and an admin may need to allow SMTP AUTH. Some newer GoDaddy mailboxes use a different platform and server name, so use the outgoing server from GoDaddy's email client settings for your plan. Port details are in [SMTP port 465 vs 587 vs 2525](/blog/smtp-port-465-vs-587-vs-2525).

## Why does sending from Gmail need a relay for these mailboxes?

Hosted mailboxes offer SMTP only, and a browser extension cannot open SMTP connections. The relay is a small Worker in your own Cloudflare account that accepts the request and sends through your host. Read [what is an SMTP relay](/blog/what-is-an-smtp-relay) for the plain-English version.

## Do I need to change DNS?

Whichever route you pick, your domain's SPF, DKIM and DMARC must cover whatever sends as you. Hosts normally publish SPF and DKIM for their own servers; in cPanel, **Email → Email Deliverability** shows the status. If you add another sending service, merge it into your one SPF record. Step-by-step help is in the [cPanel](/help/cpanel) and [GoDaddy](/help/godaddy) guides.

## What to do now, before January

- Keep your existing Gmail Send mail as entry until your replacement works; Google keeps it running until January 2027.
- Turn on forwarding to Gmail if you use POP.
- Send a test from your new route to an unrelated Gmail and check **Show original** for SPF, DKIM and DMARC PASS.
- Read the [timeline](/blog/gmail-send-as-shutdown-timeline) so you know when each change lands.

## Which option fits which person?

- **You mostly read mail in Gmail and reply rarely:** webmail is fine.
- **You reply to customers daily and live in Gmail on desktop:** a tool that restores the From picker saves time, with the limits our [limits page](/docs/limits) describes (for example, it is desktop only).
- **You need Gmail on your phone as well as desktop:** a mail app on mobile, since the Send As extension does not run in mobile Gmail.

## Will my sent mail still appear in Gmail?

Not automatically. Gmail's old Send mail as saved a copy in Sent. With other routes, the copy depends on the tool: webmail keeps it at the host, and the Send As extension BCCs a copy to your Gmail that you file with a one-time filter, as our [Gmail filter guide](/docs/gmail-filter) and [sent copy guide](/guides/file-a-sent-copy-in-gmail) describe.

## What to do next

Start with the simplest option that fits: webmail or a mail app needs no setup in Gmail. To keep replying inside Gmail on desktop, follow the [cPanel guide](/help/cpanel) or [GoDaddy guide](/help/godaddy), then the [Send As setup guide](/docs/setup).
