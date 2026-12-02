import type { TransportKind } from "./types";

/** Opens Cloudflare's one-click deploy for the relay in the user's own account. */
export const RELAY_DEPLOY_URL =
  "https://deploy.workers.cloudflare.com/?url=https://github.com/sagivo/send-as/tree/main/apps/relay";

/** The Send As relay: the default, $10 per address per month. The only server we operate. */
export const HOSTED_URL = "https://relay.getsendas.com";
/** Google OAuth client ID (public by design) used only to prove which Google account is signing in. */
export const GOOGLE_CLIENT_ID = "675791607391-irctok5ddti23g2g7dmcsgcailha25j6.apps.googleusercontent.com";

/** The hands-on guide for running everything yourself, with no account and nothing through us. */
export const MANUAL_URL = "https://getsendas.com/docs/manual";
/** The website's account page: plan, payment, adding addresses and their DNS all happen there. */
export const APP_URL = "https://getsendas.com/app";

export const DOCS_URL = "https://getsendas.com/docs/setup";
export const REPO_URL = "https://github.com/sagivo/send-as";

export interface TransportPreset {
  kind: TransportKind;
  label: string;
  hint: string;
  secretLabel: string;
}

export const PRESETS: TransportPreset[] = [
  {
    kind: "hosted",
    label: "Send As relay ($10 per address per month)",
    hint: "The easy default: sign in with Google, add the DNS records for your domain, and we send for you. Your message passes through our relay, which stores no message content. Prefer to keep everything yours? Pick another option.",
    secretLabel: "",
  },
  {
    kind: "relay",
    label: "My own relay (cPanel, GoDaddy, any SMTP host)",
    hint: "Deploy the open-source relay to your own Cloudflare account. It holds your SMTP login; this extension only holds the relay's secret.",
    secretLabel: "Relay secret (RELAY_SECRET)",
  },
  {
    kind: "resend",
    label: "Resend",
    hint: "Direct from your browser with a Resend API key. Verify your domain in Resend first.",
    secretLabel: "Resend API key",
  },
  {
    kind: "postmark",
    label: "Postmark",
    hint: "Direct from your browser with a Postmark server token. Add your domain as a sender signature first.",
    secretLabel: "Server API token",
  },
  {
    kind: "sendgrid",
    label: "SendGrid",
    hint: "Direct from your browser with a SendGrid API key (Mail Send permission). Authenticate your domain first.",
    secretLabel: "SendGrid API key",
  },
  {
    kind: "mailgun",
    label: "Mailgun",
    hint: "Direct from your browser with a Mailgun API key and your verified sending domain.",
    secretLabel: "Mailgun API key",
  },
];

/** Gmail filter that files the BCC copy: label it, skip the inbox, mark it read. */
export function filterLink(email: string): string {
  return `https://mail.google.com/mail/u/0/#create-filter/from=${encodeURIComponent(email)}`;
}

export function filterSteps(email: string): string[] {
  return [
    "In Gmail, open Settings (gear) → See all settings → Filters and Blocked Addresses → Create a new filter.",
    `In “From”, enter ${email} and choose Create filter.`,
    "Tick “Skip the Inbox”, “Mark as read” and “Apply the label” (create a label such as “Sent as " + email + "”).",
    "Choose Create filter. Copies of what you send now file themselves under that label, in the same conversation.",
  ];
}
