/**
 * Landing page copy. Swap this file per product — components stay the same.
 * Icons are names from lucide-static (https://lucide.dev/icons).
 */
export const GOOGLE_NOTICE_URL = "https://support.google.com/mail/answer/17101213?hl=en";
export const REPO_URL = "https://github.com/sagivo/send-as";
export const RELAY_DEPLOY_URL = `https://deploy.workers.cloudflare.com/?url=${REPO_URL}/tree/main/apps/relay`;

export const hero = {
  badge: { label: "January 2027", text: "Gmail is removing “Send mail as” for custom domains" },
  title: "Keep sending as you@yourbiz.com from Gmail",
  highlight: "you@yourbiz.com",
  subtitle:
    "Sign in here, add your addresses, verify your domain and activate with your welcome credit ($0 today). A small open-source extension then adds a From picker back to Gmail. About 5 minutes. Prefer to run it all yourself? Manual setup is free.",
  primaryCta: { label: "Get started", href: "/app" },
  secondaryCta: { label: "What's changing in Gmail?", href: "/gmail-send-as-removed-2027" },
  note: { text: "Google's notice", href: GOOGLE_NOTICE_URL },
};

/** Hosts we have a setup guide for (text chips, not logos). */
export const worksWith = {
  title: "Works with the mail you already have",
  items: [
    { label: "cPanel hosting", href: "/help/cpanel" },
    { label: "GoDaddy", href: "/help/godaddy" },
    { label: "Cloudflare Email Routing", href: "/help/cloudflare" },
    { label: "Resend", href: "/docs/setup" },
    { label: "Postmark", href: "/docs/setup" },
    { label: "SendGrid", href: "/docs/setup" },
    { label: "Mailgun", href: "/docs/setup" },
    { label: "Any SMTP server", href: "/docs/relay" },
  ],
};

export const features = {
  eyebrow: "Features",
  title: "Send mail as your business again",
  subtitle: "Built for solo owners and small teams who read in Gmail but send from their own domain.",
  items: [
    {
      icon: "AtSign",
      title: "A From picker in Gmail",
      text: "Choose you@yourbiz.com above the recipients in compose, reply and forward. Replying to a message sent to your business address selects that address for you.",
    },
    {
      icon: "Network",
      title: "Your choice who sees your mail",
      text: "The default Send As relay is the easy path. Prefer nothing to go through us? Send straight from your browser to your own provider, or to a relay you run yourself. No account needed.",
    },
    {
      icon: "Plug",
      title: "Three ways to send",
      text: "Sign in with Google and use the Send As relay ($5 per address per month). Or paste an API key for Resend, Postmark, SendGrid or Mailgun. Or, on cPanel, GoDaddy or any SMTP-only host, deploy a tiny relay to your own Cloudflare account.",
    },
    {
      icon: "Inbox",
      title: "A copy in Gmail, no Google permission",
      text: "Each message is also BCC'd to your Gmail and filed by a one-time filter you create. Optionally your own relay can add it straight to Sent Mail over IMAP.",
    },
    {
      icon: "ShieldCheck",
      title: "SPF, DKIM and DMARC check",
      text: "At setup the extension looks up your domain's DNS over HTTPS and tells you what to fix before your first message, so it lands in inboxes instead of spam.",
    },
    {
      icon: "LockKeyhole",
      title: "Credentials stay local",
      text: "Your API key is stored in your browser, encrypted with a passphrase you choose (AES-256-GCM). If anything looks off, “Send with Gmail instead” is one click away.",
    },
  ],
};

export const steps = {
  eyebrow: "How it works",
  title: "Five minutes from sign-in to your first send",
  items: [
    {
      title: "Set up your addresses here",
      text: "Sign in with Google, add your custom domain addresses and DNS records, and activate with your first-month welcome credit ($0 today, then $5 per address per month).",
    },
    {
      title: "Install the extension",
      text: "Chrome and Firefox. Click its icon, log in with the same Google account, and your addresses appear by themselves.",
    },
    {
      title: "Send as your domain",
      text: "Pick your business address in Gmail's new From bar, write, and press Send. Add the one-time filter so the copy lands in a label.",
    },
  ],
};

/** Why it's safe: replaces testimonials (no customers yet, so no quotes). */
export const trust = {
  eyebrow: "Privacy",
  title: "What we can see, and what we can't",
  subtitle: "You're trusting an extension with your email address and keys, so here is exactly where everything lives.",
  items: [
    {
      icon: "Server",
      title: "No message content, no logs",
      text: "With the Send As relay we store your account, addresses and plan, never your messages, and nothing is logged. Set it up manually and nothing passes through us at all. No telemetry in the extension.",
    },
    {
      icon: "KeyRound",
      title: "No Gmail permissions",
      text: "Google sign-in only tells us who you are. We never use the Gmail API or ask for Gmail access, so there is nothing for us to read in your mailbox.",
    },
    {
      icon: "LockKeyhole",
      title: "Encrypted on your device",
      text: "Credentials are stored locally, encrypted with your passphrase (AES-256-GCM, PBKDF2 with 600,000 iterations). They are decrypted in memory only while you use them.",
    },
    {
      icon: "Code",
      title: "Open source, your own relay",
      text: "The extension and the relay are MIT-licensed. The relay is stateless and keeps no logs, and it lives in your Cloudflare account, so the only party who can see your mail in transit is you.",
    },
  ],
};

export const faqs = [
  {
    q: "What is Google changing in January 2027?",
    a: "Google is removing Gmail's “Send mail as” for non-Google addresses, Gmailify, and POP fetching. After that, Gmail can't send from you@yourbiz.com through your own mail server. Forwarding into Gmail, IMAP/POP access to Gmail from other apps, Google Workspace addresses and Gmail-to-Gmail aliases are not affected. Details are in Google's notice.",
  },
  {
    q: "How does Send As work?",
    a: "A browser extension adds a From picker to Gmail compose. When you send from a custom address, the extension sends the message itself: directly to your email provider's HTTPS API with your own API key, or to a small relay you deploy to your own Cloudflare account, which sends it over SMTP. Gmail's own send is cancelled for that message, and a copy is filed in Gmail.",
  },
  {
    q: "Do you see my email or my passwords?",
    a: "No. There is no Send As backend, no account and no analytics in the extension. Your credentials are stored in your browser, encrypted with a passphrase you choose. The only servers that handle your message are your own email provider and, for SMTP hosts, your own relay in your own Cloudflare account.",
  },
  {
    q: "Does it need Google permissions?",
    a: "No. We use no Google sign-in and no Gmail API scopes. The extension works by adding to Gmail's page in your browser. The trade-off: Gmail's page can change without notice and break the extension. The Gmail integration is kept in one small module so it can be fixed quickly, and when the extension can't find what it needs it stays out of the way and Gmail sends normally.",
  },
  {
    q: "How does the copy in Gmail get there?",
    a: "By default the message is also sent to your own Gmail address as a BCC, and you create a one-time Gmail filter (label “Sent as you@yourbiz.com”, skip the inbox, mark as read) that files it. Optionally your own relay can add the copy straight to Gmail's Sent Mail over IMAP, using a Gmail app password stored as a secret in your own Worker.",
  },
  {
    q: "Which providers work?",
    a: "Direct from the extension: Resend, Postmark, SendGrid and Mailgun via your own API key. For anything with SMTP (cPanel, GoDaddy, most hosting), deploy the relay. Cloudflare Email Routing only forwards mail, so pair it with one of the API providers. More providers (SES, Fastmail, Microsoft Graph, Cloudflare Email Sending) are planned.",
  },
  {
    q: "Does incoming mail keep working?",
    a: "Yes. Keep forwarding you@yourbiz.com to your Gmail address like today. We're only replacing the sending half.",
  },
  {
    q: "Can I send attachments?",
    a: "Yes, with the extension's own Attach files button in the picker bar (about 14 MB in total). Gmail's own paperclip attachments can't be read by an extension, so if a message has them the send is refused and you can press Send with Gmail instead. Pasted and inline images aren't supported yet.",
  },
  {
    q: "Will replies stay in the same conversation?",
    a: "The extension tries to keep the thread by reading the original message's ID through Gmail's “Show original” in your own session. If it can't, it still sends and warns you that the reply may start a new thread for the recipient.",
  },
  {
    q: "What isn't supported, and what are the limits?",
    a: "Not supported: Gmail mobile apps (desktop Chrome and Firefox only), scheduled send, undo send and confidential mode for other addresses, and Outlook.com/Hotmail (Microsoft requires OAuth; planned later). Limits: about 14 MB of attachments and 50 recipients per message, plus your email provider's own quotas. The limits page has the full list.",
  },
  {
    q: "Is it in the Chrome Web Store or Firefox Add-ons?",
    a: "Not yet. Neither listing is live. For now you install it from the GitHub repository, either from a release zip or by loading the folder unpacked. The install page walks through it.",
  },
  {
    q: "What does it cost?",
    a: "$5 per send-as address per month, for as many addresses as you need (three addresses are $15 a month). Billing isn't live yet: while Send As is in beta every feature works without a licence and nothing can be purchased. The code is MIT-licensed. A licence pays for the store-built extension, updates and support, and it's a signed key checked inside the extension, so there's still no account and nothing goes through our servers.",
  },
  {
    q: "Can I just build it myself?",
    a: "Yes. The extension and the relay are open source under the MIT licence, so you can read, build and run them yourself. The licence is for the convenience of the store version, updates and support.",
  },
];

export const cta = {
  title: "Don't lose your business address in January",
  subtitle: "About five minutes to set up, $5 per address a month. Or run it yourself, free and open source.",
  button: { label: "Get started", href: "/app" },
};
