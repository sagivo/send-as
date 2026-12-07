---
title: "Gmail Extension Send As: Phone, Attachments and Limits"
description: "Send As limitations in plain terms: no phone, a 14 MB attachment cap, no scheduled send, no Outlook.com yet. Each limit comes with a workaround."
pubDate: 2026-12-01
tags: ["Product"]
faqs:
  - q: "Does Send As work in the Gmail app on my phone?"
    a: "No. It is a desktop browser extension for Chrome and Firefox, and the Gmail mobile apps cannot run extensions. On a phone, reply from your provider's own mail app, or from Gmail's mobile app if your address is added there."
  - q: "How big can attachments be with Send As?"
    a: "About 14 MB in total, and only files added with the extension's own Attach files button. Gmail's paperclip attachments can't be read, so a message that has them is refused with a Send with Gmail instead button."
  - q: "Can I use scheduled send or undo send when sending as another address?"
    a: "No. Those are Gmail features that only work when Gmail itself sends the message. When you send as another address, Send As delivers it, so scheduling, undo send and confidential mode are not available."
  - q: "Does Send As work with Outlook.com or Hotmail addresses?"
    a: "Not yet. Microsoft requires OAuth for sending, which the extension doesn't implement. It is planned. In the meantime, use Outlook's own web app or a desktop client for those addresses."
  - q: "What happens if Gmail changes its layout?"
    a: "The picker may disappear. Send As fails open: Gmail's Send stays untouched and the popup says Gmail's layout changed. Until an update lands, send from Gmail with your normal address or use your provider's webmail."
related: ["how-send-as-works-no-servers", "gmail-send-as-alternatives-2027", "use-your-hosts-webmail-instead-of-gmail"]
---

Send As does not work in the Gmail mobile apps or Safari, caps attachments at about 14 MB when added through its own button, and cannot offer scheduled send or undo send when you send as another address. Outlook.com addresses aren't supported yet. Here is each limit, with a workaround or a better tool.

We would rather you know before you rely on it. The authoritative list is the [limits page](/docs/limits); this post expands on the ones people ask about most. The reason a replacement is needed at all is Google's [removal of "Send as"](https://support.google.com/mail/answer/17101213?hl=en) for non-Google addresses in January 2027.

## Where does Send As work?

| Environment                         | Works? |
| ----------------------------------- | ------ |
| Desktop Chrome, Gmail on the web    | Yes    |
| Desktop Firefox, Gmail on the web   | Yes    |
| Safari                              | No     |
| Gmail apps on Android, iPhone, iPad | No     |

It is on [Firefox Add-ons](https://addons.mozilla.org/firefox/addon/send-as/). It isn't in the Chrome Web Store yet; in Chrome you [install it from GitHub](/install).

## Can I send from my phone?

No. The Gmail mobile apps run no extensions, so there is no From picker. Options:

- Google says the mobile app keeps supporting third-party accounts, so a custom address added there may still work; check Google's [notice](https://support.google.com/mail/answer/17101213?hl=en).
- Reply from your provider's own mail app or webmail on the phone.
- Use a mail client that connects to your provider over IMAP and SMTP.

Our post on [using your host's webmail](/blog/use-your-hosts-webmail-instead-of-gmail) covers that route.

## How do attachments work?

Files must be added with the extension's own **Attach files** button in the compose bar, up to about **14 MB in total**. Gmail's own paperclip attachments cannot be read by the extension. If they are present, the send is **refused** with a **Send with Gmail instead** button, rather than sent without your files. Pasted and inline images aren't supported yet and get the same refusal.

Workaround: attach with the extension's button, or share a link to a file in cloud storage. For heavy attachments, use your provider's webmail.

## What about recipients and quotas?

- **50 recipients** per message across To, Cc and Bcc.
- Your provider's daily or monthly limits apply ([free tiers, dated](/guides/free-smtp-for-your-domain)). The BCC copy can count as one more recipient with some providers.
- The hosted Send As relay has its own caps: up to 50 recipients and 500 messages per day per account ([hosted docs](/docs/hosted)).

For newsletters or mass mail, use a mailing tool, not this.

## Is scheduled send or undo send available?

No. Scheduled send, undo send and confidential mode are Gmail features that only work when Gmail sends the message. When Send As sends, Gmail is bypassed. Workaround: schedule in your provider's own tool if it has one, or send from Gmail with your normal address when you need these.

## Does it work with Outlook.com and Proton?

| Account                 | Status                                                                                                  | What to do                                                                                          |
| ----------------------- | ------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| Outlook.com / Hotmail   | Not yet; Microsoft requires OAuth, which isn't built                                                    | Use Outlook's web app or a desktop client; see [our Outlook guide](/guides/outlook-hotmail-send-as) |
| Proton Mail             | No; Proton connects other apps through its Bridge on your own computer, so a cloud relay can't reach it | Use Proton's own apps                                                                               |
| Yahoo, AOL, iCloud, GMX | Only through their SMTP with an app password, via a relay                                               | See the [presets](/docs/smtp-presets) and the [Yahoo guide](/guides/send-as-yahoo-from-gmail)       |

## What about threading and the Sent folder?

The extension tries to keep your reply in the same conversation by reading the original message's ID via **Show original** in your own session. If it can't, it still sends and warns that the reply may start a new thread for recipients.

Nothing lands in Gmail's Sent folder automatically. The default is a BCC plus a filter; see [why Sent is empty](/blog/gmail-sent-folder-missing-alias-replies).

## What if Gmail changes its page?

Send As works by reading and adding to Gmail's page, not through an official API, so Google can break it. When a required anchor is missing it fails open: no picker, Gmail's Send untouched, and a "Gmail's layout changed" message. A fix needs an update. Meanwhile you can send from Gmail with your normal address or from webmail. [Why we chose this approach](/blog/why-send-as-does-not-use-the-gmail-api).

## Deliverability is yours

Mail leaves from your own provider with your own DNS. The built-in check covers SPF, DKIM and DMARC but can't see everything, so send a test to an unrelated Gmail address and check **Show original**.

## When is something else a better fit?

If you need mobile, big attachments, scheduling or Safari every day, [Google Workspace](/guides/google-workspace-vs-sendas) or your provider's own app may suit you better. The [alternatives post](/blog/gmail-send-as-alternatives-2027) compares them.

## How should I think about these limits together?

They share one cause: Send As is a desktop extension that sits on top of Gmail's page and sends the message itself. Anything that depends on Gmail doing the sending (scheduling, undo, confidential mode, Gmail's paperclip) is out of reach. Anything that depends on an app we can't run in (mobile) is out too.

A practical split: use Send As for ordinary replies at your desk, and use your provider's app for the rest. Keep your normal Gmail address in the picker when you need Gmail's own features.

## What to do next

If the limits are acceptable, follow the [setup guide](/docs/setup) and keep your existing Gmail "Send mail as" entries until the replacement passes a real test.
