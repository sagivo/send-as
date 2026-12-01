---
layout: ../../layouts/GuideLayout.astro
title: Create the Gmail filter for your sent copies
crumb: Gmail filter
description: A one-time Gmail filter files the copy of each message SendAs Bridge BCCs to you, under a label, without any Google permission.
parent:
  name: Docs
  path: /docs
published: December 1, 2026
updated: December 1, 2026
---

When you send as `you@yourbiz.com`, the message goes out through your own provider, not through Gmail, so Gmail doesn't know about it. To keep the conversation in Gmail, SendAs Bridge **BCCs your own Gmail address**. A copy then arrives like any other mail. A one-time filter files it under a label so it doesn't clutter your inbox.

This needs no Google permission: you create the filter yourself in Gmail's settings.

## Create the filter

1. In Gmail click the gear icon, choose **See all settings**, then open **Filters and Blocked Addresses**.
2. Click **Create a new filter**.
3. In **From**, enter `you@yourbiz.com` (your business address).
4. Click **Create filter**.
5. Tick **Skip the Inbox (Archive it)**.
6. Tick **Mark as read**.
7. Tick **Apply the label**, choose **New label…** and name it, for example `Sent as you@yourbiz.com`.
8. Click **Create filter**.

If you send from several addresses, create one filter per address, each with its own label.

## What to expect

- The copy appears under your label shortly after you send, already read. If the recipient replies, the thread continues in your inbox.
- It is a normal message in a label, not Gmail's system **Sent** folder. Searching `label:"Sent as you@yourbiz.com"` finds it.
- Don't use filters that delete or trash messages from this address, or the copy would be lost.

## If the copy doesn't show up

- Check the **All Mail** view and **Spam**. A message from your own domain to yourself can occasionally be spam-folded; create the filter with **Never send it to Spam** ticked too.
- Make sure the extension's setting for your Gmail address is correct: the copy is sent there.
- Make sure the filter's **From** exactly matches the address you send as.

## Other ways to keep a copy

The [Sent copy guide](/guides/file-a-sent-copy-in-gmail) compares this BCC-and-filter method with IMAP saving and with no copy at all, including which providers count the BCC as an extra recipient.

## Real Sent Mail copies (optional)

If you want the message in Gmail's actual **Sent Mail** folder, your [own relay](/docs/relay) can add it over IMAP using a Gmail app password. That needs 2-Step Verification, may be unavailable on some Google Workspace accounts, and the app password grants wider mailbox access, so it is optional and off by default.
