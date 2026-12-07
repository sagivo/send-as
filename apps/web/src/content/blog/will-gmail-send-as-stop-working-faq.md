---
title: "Will Gmail Send As Stop Working? 10 Quick Answers"
description: "Will Gmail send as stop working for your address? Short answers for Workspace, aliases, cPanel, GoDaddy, Cloudflare, Yahoo, Outlook, forwarding and mobile."
pubDate: 2026-12-01
tags: ["Gmail change 2027"]
faqs:
  - q: "Will Gmail send as stop working for custom domains?"
    a: "For custom domains hosted outside Google, yes. Google's notice says Send as for third-party accounts is fully removed in January 2027. Custom domains on Google Workspace are not affected, and forwarding incoming mail into Gmail keeps working."
  - q: "Will my Google Workspace addresses stop working?"
    a: "No. Google says Google Workspace addresses and Gmail-to-Gmail aliases are not affected by the removal of Send as for third-party accounts. Admins can keep managing alternate addresses and aliases in Workspace as before."
  - q: "Can I keep my current Send mail as setup until January?"
    a: "Per Google, existing setups keep working until January 2027, though from Q3 to Q4 2026 Gmail may restrict new configurations. Keep your current entry until a replacement has passed a real test."
  - q: "Does forwarding to Gmail stop?"
    a: "No. Google states that forwarding mail from a third-party provider to your Gmail address still works. Only sending as that address from Gmail, Gmailify and POP fetching are removed."
related:
  [
    "gmail-send-mail-as-ending-january-2027",
    "check-if-gmail-uses-send-mail-as-or-pop",
    "before-gmail-send-as-ends-checklist",
  ]
---

Gmail Send as will stop working for addresses that are not Google accounts, in January 2027. Will Gmail send as stop working for you specifically? It depends on where your address lives. Workspace addresses and Gmail aliases are fine; custom domains on other hosts, Yahoo and Hotmail are not. Source: [Google's notice](https://support.google.com/mail/answer/17101213?hl=en) (checked 2026-12-01).

## Will it stop working for my custom domain on Google Workspace?

No. Google says Google Workspace addresses are not affected. Workspace admins can keep managing alternate addresses and aliases as before.

## Will it stop for a Gmail-to-Gmail alias?

No. Sending from another Gmail address you own, or from Workspace aliases, is listed as unchanged. See [which aliases survive](/guides/which-gmail-aliases-survive).

## Will it stop for a cPanel or GoDaddy mailbox?

Sending as that address from Gmail will stop. Your host's mailbox is a third-party account as far as Google is concerned. Receiving does not change if you forward the mailbox to Gmail. Setup help: [cPanel](/help/cpanel), [GoDaddy](/help/godaddy).

## What about Cloudflare Email Routing?

Cloudflare Email Routing only forwards incoming mail, so your replies from Gmail went through some other SMTP service. That Send as entry is what ends. Forwarding itself is untouched. We cover the sending side in [sending from Gmail with Cloudflare Email Routing](/guides/send-from-gmail-cloudflare-email-routing).

## What about Yahoo, Hotmail and Outlook.com?

Google's notice uses Yahoo and Hotmail as its examples of third-party addresses Gmail can no longer send as. Use the provider's own site or app, or a desktop client. See the [Yahoo](/guides/send-as-yahoo-from-gmail) and [Outlook](/guides/outlook-hotmail-send-as) guides.

## Does forwarding into Gmail stop?

No. Google says forwarding from a third-party provider is independent of Send as. What breaks is replying as that address. Some providers charge for forwarding or do not offer it, so check yours ([provider table](/guides/pop3-alternative)).

## Do I lose mail I already imported?

No. Messages already imported into Gmail stay in your mailbox, according to Google. What stops is Gmail fetching new mail by POP.

## What about the Gmail mobile app?

Google says adding and using non-Google accounts in the Gmail apps for Android, iPhone and iPad is unchanged, and suggests the apps as an option. The notice is internally unclear about whether sending as a third-party address from a Send as entry also continues in the apps, so test it on your own device before relying on it.

## Can I keep my current setup until January?

Yes, in principle. Google says the features still work until January 2027, but from Q3 to Q4 2026 Gmail may restrict new configurations. So do not delete your existing entry, and do not plan to add new ones. Test a replacement early, using the [pre-shutdown checklist](/blog/before-gmail-send-as-ends-checklist).

## How do I find out whether I am affected?

Open your Gmail settings and look at what is listed under Send mail as and Check mail from other accounts. Menus can change, so our guide on [checking whether Gmail uses Send mail as or POP](/blog/check-if-gmail-uses-send-mail-as-or-pop) shows how to read them.

## Will it stop working for a shared mailbox or a team?

If several people send as the same third-party address through their own Gmail accounts, each of those Send mail as entries ends. Count the people involved, not just the addresses, and give each a tested replacement. Google Workspace shared setups managed by an admin are not part of the removal.

## Is anything about this still uncertain?

A few details are unclear in Google's notice, most notably sending from third-party accounts in the mobile apps. We state what Google says and flag where it is unclear. The notice can also be updated, so reread it before you act and check your own Gmail settings, since menus and behaviour can change. If an answer here conflicts with what you see in Gmail, trust Gmail and Google's page.

## What to do next

For the full picture and your options, read [the overview of the January 2027 change](/blog/gmail-send-mail-as-ending-january-2027). If you keep a free Gmail and a custom domain and want the From picker in compose, [Send As](/docs/setup) is one open-source option for desktop Chrome and Firefox. It is on [Firefox Add-ons](https://addons.mozilla.org/firefox/addon/send-as/) (Chrome installs from GitHub for now) and billing is not live, so there is no charge during the beta.
