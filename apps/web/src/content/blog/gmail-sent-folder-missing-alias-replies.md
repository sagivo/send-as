---
title: "Gmail Sent Folder Missing Emails Sent From Another Address"
description: "Gmail sent folder missing emails you sent from another address? Why it happens and three ways to fix it: BCC with a filter, IMAP save or no copy."
pubDate: 2026-12-01
tags: ["Setup"]
faqs:
  - q: "Why are emails I send from another address missing from Gmail's Sent folder?"
    a: "Because they were sent through your own email provider, not through Gmail. Gmail only files messages it sends itself in Sent. Anything delivered by another server has to be added to Gmail separately, for example as a BCC copy."
  - q: "How do I keep a copy of messages sent as my custom address?"
    a: "With Send As, the default is a BCC to your own Gmail address plus a one-time filter that labels it and skips the inbox. You can instead save into the real Sent folder over IMAP with your own relay, or keep no copy."
  - q: "Does the BCC copy show up in the Sent folder?"
    a: "No. It arrives as a normal message under the label your filter applies, marked read. Searching by that label finds it. Only the optional IMAP save places a copy in Gmail's real Sent Mail folder."
  - q: "Does the BCC copy count against my provider's sending limit?"
    a: "With some providers it counts as one more recipient, so it can use up a small daily or monthly quota faster. Check how your provider counts recipients, or choose a different copy mode."
related:
  ["how-send-as-works-no-servers", "why-send-as-does-not-use-the-gmail-api", "forward-custom-domain-email-to-gmail"]
---

Gmail's Sent folder only holds mail that Gmail itself sent. If you reply as `you@yourbiz.com` through a Send As extension, your own provider delivers the message, so Gmail never sees it and nothing lands in Sent. To keep a copy you have to add one to Gmail yourself, and there are three ways to do that.

This isn't a bug. It is how sending from another server works, and it matters more as Google [removes "Send as"](https://support.google.com/mail/answer/17101213?hl=en) for non-Google addresses in January 2027.

## Why replies from another address skip the Sent folder

Gmail's classic "Send mail as" worked by handing the message to your host's SMTP server from within Gmail, so Gmail could file its own copy. An extension that sends through a provider API or relay does not go through Gmail's sending path.

Gmail's API could in principle insert a message into Sent, but doing so needs a restricted Gmail scope. Send As asks for none ([why](/blog/why-send-as-does-not-use-the-gmail-api)), so it uses other routes.

## What are the three ways to keep a copy?

|                                  | BCC + filter (default)                                                                   | IMAP save                                                           | No copy                  |
| -------------------------------- | ---------------------------------------------------------------------------------------- | ------------------------------------------------------------------- | ------------------------ |
| How                              | A BCC to your own Gmail address arrives as a normal message; a one-time filter labels it | Your own relay appends the message to Gmail's Sent folder over IMAP | Nothing is kept in Gmail |
| Gmail credential                 | None                                                                                     | A Gmail app password, stored as a secret on your own Worker         | None                     |
| Where it lands                   | A label you choose, marked read, out of the inbox                                        | The real Sent Mail folder                                           | Nowhere                  |
| Works with                       | API providers and relays                                                                 | Your own relay only                                                 | All                      |
| Extra recipient on your provider | Yes, with some providers                                                                 | No                                                                  | No                       |
| Main catch                       | Not the system Sent folder                                                               | The app password opens your whole mailbox over IMAP                 | No record in Gmail       |

We recommend the first. The detailed comparison is in [the Sent copy guide](/guides/file-a-sent-copy-in-gmail).

## How do I set up the BCC copy and filter?

The extension adds the BCC for you. You create the filter once per address:

1. In Gmail open **Settings**, then **See all settings**, then **Filters and Blocked Addresses**.
2. Choose **Create a new filter** and put `you@yourbiz.com` in **From**.
3. Choose **Create filter**, then tick **Skip the Inbox**, **Mark as read** and **Apply the label**.
4. Name the label, for example `Sent as you@yourbiz.com`, and save.
5. Optionally tick **Never send it to Spam**, since a message from your own domain to yourself can occasionally be spam-folded.

The [Gmail filter page](/docs/gmail-filter) has the same steps with troubleshooting. Don't add a filter that deletes mail from that address, or you will delete the copy.

To find copies later, search for `label:"Sent as you@yourbiz.com"`.

## When is IMAP save worth it?

Pick it only if you need the literal Sent Mail folder, for example because other tools read it. It needs:

- 2-Step Verification on your Google account;
- a Gmail app password, which Google says may be unavailable with security-key-only 2-Step Verification, on work or school accounts, or with Advanced Protection;
- your own [relay](/blog/self-host-smtp-relay-on-cloudflare-workers), with `GMAIL_ADDRESS` and `GMAIL_APP_PASSWORD` set as secrets.

An app password gives whoever holds it IMAP access to your whole mailbox. That is why it is opt-in and why we default to the filter.

## What if the copy doesn't arrive?

- Check **All Mail** and **Spam** first.
- Confirm that the Gmail address in the extension's settings is the one you expect, since the BCC goes there.
- Make sure the filter's **From** exactly matches the address you send as.
- Check that you didn't set the filter to delete or trash.

## Does it affect replies and threading?

A recipient's reply comes back to your forwarded address and into your inbox as usual. The extension also tries to keep your reply in the same thread for recipients by reading the original message's ID through **Show original** in your own session; if it can't, it sends anyway and warns that the reply may start a new thread. See [limits](/docs/limits). For the receiving half, see [forwarding your domain's mail into Gmail](/blog/forward-custom-domain-email-to-gmail).

## Should I skip the copy altogether?

If you only send occasionally and never need to look back, no copy is a reasonable choice. It is the least moving parts: no filter, no extra recipient on your provider's quota, no credential. The cost is that Gmail has no record, so you can't search for what you sent. Your provider may keep its own record, but that varies; check its settings instead of assuming.

A middle option is a plus-address: BCC to `you+sent@gmail.com` and filter on that, so the filter can't match other mail from the same sender. The [Sent copy guide](/guides/file-a-sent-copy-in-gmail) explains how.

## Will old messages show up too?

No. Only messages sent after you set up the copy are filed. Mail you sent earlier through Gmail's own "Send mail as" is already in your Sent folder and stays there, so you don't lose history by switching. Create the filter before your first real send, so the first copy is labelled and read from the start instead of landing in your inbox.

## What to do next

Create the filter on the [Gmail filter page](/docs/gmail-filter), or compare the modes in [the Sent copy guide](/guides/file-a-sent-copy-in-gmail). If you haven't installed yet, start with the [setup guide](/docs/setup).
