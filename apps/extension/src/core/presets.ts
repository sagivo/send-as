import type { TransportKind } from "./types";

/** Opens Cloudflare's one-click deploy for the relay in the user's own account. */
export const RELAY_DEPLOY_URL =
  "https://deploy.workers.cloudflare.com/?url=https://github.com/sagivo/sendas-bridge/tree/main/apps/relay";

export const DOCS_URL = "https://sendas-bridge-web.pages.dev/docs/setup";
export const REPO_URL = "https://github.com/sagivo/sendas-bridge";

export interface TransportPreset {
  kind: TransportKind;
  label: string;
  hint: string;
  secretLabel: string;
}

export const PRESETS: TransportPreset[] = [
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
