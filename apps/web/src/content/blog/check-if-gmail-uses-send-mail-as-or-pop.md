---
title: "Check If Gmail Uses Send Mail As or POP (5-Minute Audit)"
description: "Check mail from other accounts in Gmail settings and find every Send mail as address you rely on, before Google removes them. Includes an audit worksheet."
pubDate: 2026-12-01
tags: ["Gmail change 2027", "Setup"]
faqs:
  - q: "How do I see which addresses Gmail can send as?"
    a: "On Gmail on the web, open Settings, choose See all settings, then the Accounts and Import tab. The Send mail as section lists each address Gmail can send from. Google can rearrange menus, so look for those section names if the layout differs."
  - q: "How do I know if Gmail is fetching mail with POP?"
    a: "In the same Accounts and Import tab, look at Check mail from other accounts. Any account listed there is pulled into Gmail by POP, and that feature is removed in January 2027."
  - q: "How can I tell a Gmail alias from a third-party address?"
    a: "An address ending in gmail.com or a Google Workspace address is a Google account and is unaffected. An address on any other provider, or a custom domain hosted elsewhere, is third-party. If the entry names a non-Google SMTP server, it is third-party."
  - q: "Will deleting entries now make the audit easier?"
    a: "Do not delete anything yet. Google says existing setups keep working until January 2027. Record each entry first, and only remove one after a replacement has passed a real test."
related:
  [
    "will-gmail-send-as-stop-working-faq",
    "before-gmail-send-as-ends-checklist",
    "gmail-send-mail-as-ending-january-2027",
  ]
---

To check whether Gmail uses Send mail as or POP, open Gmail on the web, go to Settings, See all settings, then the Accounts and Import tab. "Send mail as" lists your sending addresses and "Check mail from other accounts" lists POP fetching. Anything non-Google there is affected by [Google's January 2027 removal](https://support.google.com/mail/answer/17101213?hl=en).

This is how Gmail's settings are organised at the time of writing (2026-12-01). Google changes menus and wording, so if yours differ, look for the same section names.

## How do I open the right settings page?

1. On a computer, open Gmail in your browser.
2. Click the gear icon, then **See all settings**.
3. Open the **Accounts and Import** tab.
4. Find two sections: **Send mail as** and **Check mail from other accounts**.

Do this in every Gmail account you use. A second inbox you forgot about can hold its own entries.

## What does each section tell me?

**Send mail as** lists the addresses you can pick in the From field. Each entry has a name, an address and often a note such as "default". Open **edit info** on an entry (read only, no changes needed) to see whether it uses a non-Google SMTP server.

**Check mail from other accounts** lists accounts Gmail fetches by POP. Each shows the address and when it last checked. This is the "POP fetching" Google is removing, and it is separate from forwarding.

If your Gmail also shows Gmailify on an account, note that too. See [what Gmailify's end means](/blog/gmailify-ending-what-you-lose).

## How can I tell which entries are affected?

| Entry looks like                                    | Type           | Affected in January 2027? |
| --------------------------------------------------- | -------------- | ------------------------- |
| `name@gmail.com` as an extra address                | Gmail-to-Gmail | No                        |
| Address on your Google Workspace domain             | Workspace      | No                        |
| `you@yourbiz.com` with SMTP from your host          | Third-party    | Yes, sending              |
| `you@yahoo.com`, `you@hotmail.com`                  | Third-party    | Yes, sending              |
| Entry whose server is a transactional email service | Third-party    | Yes, sending              |
| Listed under Check mail from other accounts         | POP fetching   | Yes                       |

If an address is a custom domain, ask where its mailboxes are hosted. If the answer is Google Workspace, you are fine. If it is your web host, GoDaddy, Namecheap or a forwarding service, it is third-party. More cases are in [which aliases survive](/guides/which-gmail-aliases-survive).

## Audit worksheet

Copy this into a note and fill one row per entry.

| Address | Where it sends from (provider) | Sent as in Gmail? | Fetched by POP? | Forwarding in place? | Replacement chosen | Tested on |
| ------- | ------------------------------ | ----------------- | --------------- | -------------------- | ------------------ | --------- |
|         |                                |                   |                 |                      |                    |           |
|         |                                |                   |                 |                      |                    |           |
|         |                                |                   |                 |                      |                    |           |

For "forwarding in place", check at the provider, not in Gmail. Forwarding is not changing, but you want proof it works. Send a message from a different provider to each address and see whether it lands.

## What do I do with what I find?

- **Send as entries on a custom domain:** choose how you will send. See [custom domain email without Workspace](/guides/custom-domain-email-without-workspace) or the [Workspace comparison](/guides/google-workspace-vs-sendas).
- **POP accounts:** turn on forwarding at the other provider. Availability varies by provider ([provider table](/guides/pop3-alternative)).
- **Yahoo or Hotmail:** use the provider's own site or app.

Keep the existing entries for now. Google says they keep working until January 2027, though Gmail may restrict new configurations in the meantime.

## What if I cannot find these sections?

Gmail changes its settings from time to time, and Google says adding third-party accounts on the web is already discontinued, so some options may look different or be greyed out. Try the search box inside Settings, or look at the From dropdown when you compose a message: every address listed there came from a Send mail as entry. If the dropdown shows only your own Gmail address, you probably have nothing to migrate for sending.

## Do I also need to check my phone?

The Gmail mobile apps keep their own list of accounts, and Google says third-party accounts there are unchanged. Still, note which accounts you added on your phone, so that after January you know whether you read an address in the app or in the browser.

## How do I find hidden dependencies?

Think about who else sends as your address: an invoicing tool, a contact form, a colleague. Those do not use Gmail's Send mail as and are not affected, but they do rely on the same SPF and DKIM records, so any change to your DNS should include them.

## What to do next

Take your filled-in worksheet to the [pre-shutdown checklist](/blog/before-gmail-send-as-ends-checklist) and put dates on each step. If your answer is "custom domain, free Gmail", [Send As](/docs/setup) is one open-source option among several: it adds a From picker in desktop Chrome and Firefox, does not work on mobile, is on [Firefox Add-ons](https://addons.mozilla.org/firefox/addon/send-as/) but not yet in the Chrome Web Store, and has no charge during the beta since billing is not live.
