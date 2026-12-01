---
layout: ../layouts/GuideLayout.astro
title: Install the Send As extension
crumb: Install
description: Send As is an open-source extension for Chrome and Firefox. The store listings aren't live yet, so install it from GitHub in a few clicks.
published: December 1, 2026
updated: December 1, 2026
---

Send As is an open-source (MIT) browser extension. There is **no account to create**: you install it, tell it how to send, and a From picker appears in Gmail.

> **Not in the stores yet.** The Chrome Web Store and Firefox Add-ons listings are not live. Until they are, install from the [GitHub repository](https://github.com/sagivo/send-as) as below. This page will link the store listings once they exist.

## Choose your browser

| Browser                       | Status                          | How                                                  |
| ----------------------------- | ------------------------------- | ---------------------------------------------------- |
| Chrome, Edge, Brave (desktop) | Web Store listing: **soon**     | [Install from GitHub](#chrome-and-chromium-browsers) |
| Firefox (desktop)             | Add-ons (AMO) listing: **soon** | [Install from GitHub](#firefox)                      |
| Gmail mobile apps, Safari     | Not supported                   | The Gmail apps don't run extensions                  |

## Chrome and Chromium browsers

1. Open the [GitHub repository](https://github.com/sagivo/send-as) and download the latest **chrome** zip from **Releases** (or clone the repository and build it, see its README).
2. Unzip it to a folder you will keep, because Chrome loads the extension from there.
3. Go to `chrome://extensions` and turn on **Developer mode** (top right).
4. Click **Load unpacked** and choose the unzipped folder.
5. Pin the Send As icon from the puzzle-piece menu so you can find its settings.

Chrome may show a banner about developer-mode extensions when you restart. That is expected for extensions installed this way.

## Firefox

1. Download the latest **firefox** zip from **Releases** on GitHub.
2. Go to `about:debugging#/runtime/this-firefox` and click **Load Temporary Add-on**, then choose the zip (or its `manifest.json`).
3. Temporary add-ons are removed when Firefox closes, so repeat this after a restart until the AMO listing is live.

## After installing

**Using the Send As relay?** Set up your addresses on [your account page](/app) first (or now). Then click the Send As icon in the toolbar and choose **Log in with Google** with the same account; your addresses appear by themselves.

**Setting it up yourself?** Click the icon, choose **Advanced settings** and follow the [manual setup guide](/docs/manual). In short:

1. Choose how to send: an **email API key** (Resend, Postmark, SendGrid, Mailgun) or your own **relay** for SMTP hosts such as cPanel and GoDaddy.
2. Let the extension check your domain's SPF, DKIM and DMARC.
3. Create the one-time [Gmail filter](/docs/gmail-filter) that files your sent copies.
4. Send a test message.

## What permissions the extension asks for

- **Gmail's page** (`mail.google.com`) to add the From picker and to read the message you are sending.
- **Your email provider or relay**, to send the message to the address you configure.
- **Local storage**, for your settings and your passphrase-encrypted credentials.

It asks for no Google account access and no access to other sites. The [privacy model](/docs/privacy-model) explains what each part can see.

## Updating and removing

Download the new release zip and replace the folder (then reload the extension on `chrome://extensions`). To remove it, delete the extension from your browser; its stored settings go with it. If you deployed a relay, [delete it from your Cloudflare account](/docs/relay#update-or-delete-your-relay).
