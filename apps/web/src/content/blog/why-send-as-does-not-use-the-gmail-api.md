---
title: "Why Send As Doesn't Use the Gmail API (No Gmail Scopes)"
description: "Looking for a Gmail API restricted scope alternative? Why Send As works on the compose window instead, what that costs in fragility, and what you get back."
pubDate: 2026-12-01
tags: ["Privacy & security"]
faqs:
  - q: "Why doesn't Send As use the Gmail API?"
    a: "Because mail-reading Gmail scopes are restricted ones that require an annual security assessment, and because any such scope would give a tool access to your mailbox. Send As only works on the compose window you are using, so it asks Google for nothing."
  - q: "What does Send As ask Google for?"
    a: "No Gmail scopes. The only Google sign-in is optional, uses openid and email for identity only, and exists solely for the hosted Send As relay. If you use your own provider or relay, you never sign in with Google."
  - q: "What is the downside of working on Gmail's page instead of the API?"
    a: "Gmail's page is not a public interface, so Google can change it and break the picker. Send As then fails open: the picker disappears and Gmail's own Send keeps working, until an update restores the integration."
  - q: "Can Send As read my inbox?"
    a: "It has no Gmail API access and requests no mailbox permission. In the browser it reads the compose window you are using and, for replies, the conversation you are replying to. It does not read other messages."
related: ["how-send-as-works-no-servers", "is-gmail-send-as-extension-safe", "how-send-as-protects-your-passwords"]
---

Send As does not use the Gmail API because it does not need it, and because every Gmail scope that reads or writes mail is a restricted scope, which means an annual security assessment for the developer and mailbox-level access for the tool. Send As works on the compose window in your browser and requests no Gmail scopes at all.

That is a trade, not a free lunch. This page explains both sides, since the choice affects your risk and how reliable the tool is.

## What is a Gmail restricted scope?

OAuth scopes are the permissions a Google sign-in grants. Scopes that touch the contents of a mailbox are classed as restricted, and apps that use them are expected to pass a security assessment on a recurring basis. We describe it as annual, as we did in the [introduction post](/blog/introducing-send-as); check Google's current developer documentation for the exact terms, which we are not summarising here.

For a user the practical meaning is simpler: a tool with such a scope can act on your mailbox. If the tool's company or its servers are compromised, so is that access.

Google's own [notice](https://support.google.com/mail/answer/17101213?hl=en) about the removal of "Send as" warns about services that imitate it: it says to be careful because they often need your email credentials or OAuth tokens. We take that warning seriously, so our design avoids needing either for Gmail.

## What Send As does instead

The extension runs on `mail.google.com` and reads and adds to the compose window you are writing in. To work, it needs:

- the recipients, subject and body of that draft;
- for a reply, the conversation you are replying to, to preselect the address and keep threading;
- your signed-in Gmail address, to pre-fill setup.

It asks the browser for `storage` and `mail.google.com`. Access to your provider's website is requested one origin at a time. It has no access to your other messages, no Gmail credentials and no OAuth token for your mailbox.

The one Google sign-in in the product is for the [hosted Send As relay](/docs/hosted). It uses `openid` and `email`, which prove who you are and nothing more, and it is optional. With your own provider or relay, there is no Google sign-in anywhere.

## What does the DOM approach cost?

Be clear-eyed about these.

| Cost                           | What it means for you                                                                                                                                                                                               |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Fragility                      | Gmail's markup can change without notice and break the picker.                                                                                                                                                      |
| Fix latency                    | A fix needs an extension update, and updates can wait on a store review (we are on [Firefox Add-ons](https://addons.mozilla.org/firefox/addon/send-as/), not yet in the Chrome Web Store; see [install](/install)). |
| Narrower features              | No Gmail-native scheduled send, undo send or confidential mode when sending as another address. See [limits](/docs/limits).                                                                                         |
| No real Sent folder by default | Without the Gmail API, copying into Sent needs a BCC and filter, or an IMAP app password.                                                                                                                           |

The last one is the direct consequence of skipping the API. The [Sent copy guide](/guides/file-a-sent-copy-in-gmail) covers the options, and [why replies don't show in Sent](/blog/gmail-sent-folder-missing-alias-replies) explains the cause.

## How does the extension fail?

It fails open. All knowledge of Gmail's markup is in one module, with ordered selector fallbacks. If a required anchor is missing, the extension does not guess: it stops hooking in, Gmail's Send is left alone, and the popup reports that Gmail's layout changed and what it could not find. You can still reply from Gmail with your normal address, or from your provider's webmail.

## What do you get in return?

- **A smaller blast radius.** There is no token that grants access to your mailbox, so there is nothing of that kind to steal.
- **No Google review dependency.** Our availability does not hinge on a Google approval process.
- **A shorter permission list,** enforced by an automated test in the repository.
- **Verifiable behaviour.** The code is open source, and your browser's network tab shows the extension's requests.

It is not a claim of perfect safety. A compromised browser profile or a malicious update to any extension is still a risk; [how Send As protects your passwords](/blog/how-send-as-protects-your-passwords) lists what we can and cannot protect against, and the [privacy model](/docs/privacy-model) goes further.

## Is the trade right for you?

Choose a tool built on the Gmail API if you need features only the API gives and accept granting mailbox access. Choose Send As if you would rather grant no mailbox access and accept occasional breakage. If neither suits you, the [alternatives](/blog/gmail-send-as-alternatives-2027) include Google Workspace and your provider's own webmail.

## Who should not use an extension like this?

If you manage mail for a team, need audit trails, or must meet a compliance requirement, a browser extension that works on a web page is a poor foundation. Google Workspace, with its admin controls, fits better ([comparison](/guides/google-workspace-vs-sendas)).

The same goes if you can't tolerate a feature disappearing for a few days after a Gmail change. The extension is built for individuals and small businesses who want to keep a free Gmail and are comfortable with that risk. We would rather tell you than have you find out the day the picker vanishes.

## How can you verify the no-scopes claim?

Check the extension's manifest: the permission list is short and an automated test in the repository enforces it. Then look at the Google sign-in screen if you ever use the hosted relay; it asks only for your identity, not for access to mail. If either ever shows a Gmail scope, something is wrong, and we want to know.

## What to do next

Read the [privacy model](/docs/privacy-model), then [install Send As](/install) if the trade suits you. Send As isn't endorsed by Google.
