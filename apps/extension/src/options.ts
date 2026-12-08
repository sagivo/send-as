import { loadAccount } from "./core/account";
import { checkDomain } from "./core/dns";
import {
  allowedAddresses,
  BILLING_LIVE,
  clearLicence,
  getLicenceStatus,
  monthlyCost,
  PAYMENT_LINK_URL,
  PORTAL_URL,
  PRICE_PER_ADDRESS_USD,
  saveLicence,
  type LicenceStatus,
} from "./core/licence";
import { isEmail } from "./core/mime";
import {
  APP_URL,
  DOCS_URL,
  filterLink,
  filterSteps,
  MANUAL_URL,
  PRESETS,
  RELAY_DEPLOY_URL,
  REPO_URL,
} from "./core/presets";
import { deleteSender, loadSettings, saveSettings, upsertSender } from "./core/settings";
import { chromeStore } from "./core/store";
import { SPF_INCLUDES, TransportError, transportFor } from "./core/transports";
import { relayBase } from "./core/transports/relay-util";
import {
  domainOf,
  type CopyMode,
  type DnsReport,
  type GmailAccount,
  type Sender,
  type SendOutcome,
  type TransportConfig,
  type TransportKind,
} from "./core/types";
import { LockedError, MIN_PASSPHRASE, Vault, WrongPassphraseError } from "./core/vault";
import { $, h } from "./ui/dom";

const local = chromeStore("local")!;
const vault = new Vault(local, chromeStore("session"));
const app = $("#app");
const fetchFn = globalThis.fetch.bind(globalThis);

/** Per-address panel content that survives re-renders (test results etc.). */
const panels = new Map<string, Node>();

async function render() {
  const [settings, account, exists, unlocked, licence] = await Promise.all([
    loadSettings(local),
    loadAccount(local),
    vault.exists(),
    vault.isUnlocked(),
    getLicenceStatus(local),
  ]);
  app.replaceChildren(
    ...[
      h(
        "div",
        { class: "brand-head" },
        h("img", { class: "logo-mark", src: "icons/128.png", alt: "", width: 28, height: 28, "aria-hidden": "true" }),
        h("h1", { style: "margin:0" }, "Advanced settings"),
      ),
      account
        ? h(
            "div",
            { class: "card row" },
            h(
              "div",
              { class: "grow" },
              h("strong", {}, `Send As account: ${account.email}`),
              h("div", { class: "muted small" }, "Your hosted addresses, DNS and billing live on the website."),
            ),
            h("a", { href: APP_URL, target: "_blank", rel: "noreferrer" }, "Manage on getsendas.com ↗"),
          )
        : null,
      h(
        "p",
        { class: "muted" },
        "Manual setup: use your own relay or email provider. Everything below is stored in this browser only; nothing is sent to us. Using the Send As relay? Your addresses are managed at getsendas.com/app.",
      ),
      h(
        "p",
        { class: "small" },
        h("a", { href: MANUAL_URL, target: "_blank", rel: "noreferrer" }, "Manual setup guide"),
        " · ",
        h("a", { href: DOCS_URL, target: "_blank", rel: "noreferrer" }, "Setup basics"),
        " · ",
        h("a", { href: REPO_URL, target: "_blank", rel: "noreferrer" }, "Source code (MIT)"),
      ),
      vaultCard(exists, unlocked),
      account ? null : billingCard(licence, settings.senders.length),
      h("h2", {}, "Sending addresses"),
      ...settings.senders.map((sender) => senderCard(sender, unlocked)),
      h(
        "div",
        { class: "row" },
        h(
          "button",
          {
            class: "primary",
            onclick: () => {
              const allowed = allowedAddresses(licence);
              if (allowed !== null && settings.senders.length >= allowed) {
                return void alert(
                  allowed === 0
                    ? "Add a licence key first (Billing section above): each send-as address is $10 a month."
                    : `Your licence covers ${allowed} address${allowed === 1 ? "" : "es"}. Increase the quantity in Manage billing, then paste the new licence key.`,
                );
              }
              void openForm();
            },
          },
          "Add a sending address",
        ),
      ),
      h("h2", {}, "Preferences"),
      h(
        "label",
        { class: "row", style: "font-weight:400" },
        h("input", {
          type: "checkbox",
          style: "width:auto",
          ...(settings.rememberLast ? { checked: true } : {}),
          onchange: async (e: Event) => {
            const next = await loadSettings(local);
            next.rememberLast = (e.target as HTMLInputElement).checked;
            await saveSettings(local, next);
          },
        }),
        "Start new messages with the address I used last",
      ),
    ].filter((n): n is HTMLElement => !!n),
  );
}

// ---- passphrase vault -----------------------------------------------------

function vaultCard(exists: boolean, unlocked: boolean): HTMLElement {
  const error = h("p", { class: "error small", role: "alert" });
  const pass = h("input", {
    id: "vault-pass",
    type: "password",
    autocomplete: exists ? "current-password" : "new-password",
    "aria-label": "Passphrase",
  });
  if (!exists) {
    const confirm = h("input", {
      id: "vault-pass2",
      type: "password",
      autocomplete: "new-password",
      "aria-label": "Repeat passphrase",
    });
    return h(
      "div",
      { class: "card" },
      h("h3", {}, "1 · Create a passphrase"),
      h(
        "p",
        { class: "muted" },
        "It encrypts the API keys and secrets saved in this browser (AES-256-GCM). We can't recover it, so keep it somewhere safe.",
      ),
      h("label", { for: "vault-pass" }, "Passphrase"),
      pass,
      h("div", { class: "hint" }, `At least ${MIN_PASSPHRASE} characters.`),
      h("label", { for: "vault-pass2" }, "Repeat passphrase"),
      confirm,
      error,
      h(
        "div",
        { class: "row" },
        h(
          "button",
          {
            class: "primary",
            onclick: async () => {
              if (pass.value !== confirm.value) return void (error.textContent = "The passphrases don't match.");
              try {
                await vault.create(pass.value);
                await render();
              } catch (e) {
                error.textContent = (e as Error).message;
              }
            },
          },
          "Create passphrase",
        ),
      ),
    );
  }
  if (!unlocked) {
    const submit = async () => {
      try {
        await vault.unlock(pass.value);
        await render();
      } catch (e) {
        error.textContent = e instanceof WrongPassphraseError ? e.message : "Couldn't unlock.";
      }
    };
    pass.addEventListener("keydown", (e) => e.key === "Enter" && void submit());
    return h(
      "div",
      { class: "card" },
      h("h3", {}, "Locked"),
      h("p", { class: "muted" }, "Enter your passphrase to add or change addresses, and to send from Gmail."),
      pass,
      error,
      h(
        "div",
        { class: "row", style: "margin-top:8px" },
        h("button", { class: "primary", onclick: () => void submit() }, "Unlock"),
      ),
    );
  }
  return h(
    "div",
    { class: "card row" },
    h("span", { class: "pass" }, "Unlocked"),
    h("span", { class: "muted grow small" }, "Stays unlocked until you close the browser (or 12 hours)."),
    h(
      "button",
      {
        onclick: async () => {
          await vault.lock();
          await render();
        },
      },
      "Lock now",
    ),
  );
}

// ---- billing ----------------------------------------------------------------

function billingCard(status: LicenceStatus, used: number): HTMLElement {
  const error = h("p", { class: "error small", role: "alert" });
  const key = h("input", { type: "text", autocomplete: "off", placeholder: "sab1.…", "aria-label": "Licence key" });
  const save = h(
    "button",
    {
      onclick: async () => {
        error.textContent = "";
        try {
          await saveLicence(local, key.value);
          await render();
        } catch (e) {
          error.textContent = (e as Error).message;
        }
      },
    },
    "Save licence key",
  );

  const link = (href: string, label: string) =>
    href ? h("a", { href, target: "_blank", rel: "noreferrer" }, label) : null;
  const date = (exp: number) => new Date(exp * 1000).toLocaleDateString();
  const licence = "licence" in status ? status.licence : null;
  let headline: string;
  switch (status.kind) {
    case "beta":
      headline =
        "Billing isn't live yet. Every feature works without a licence while Send As is in beta, and nothing is charged.";
      break;
    case "active":
      headline = `Licensed for ${status.licence.addresses} address${status.licence.addresses === 1 ? "" : "es"} ($${monthlyCost(status.licence.addresses)} a month). ${
        status.grace ? "It has lapsed: renew now." : `Valid until ${date(status.licence.exp)}.`
      } You're using ${used}.`;
      break;
    case "expired":
      headline = `Your licence ended on ${date(status.licence.exp)}. Renew it to keep sending from custom addresses.`;
      break;
    case "invalid":
      headline = `${status.reason} Paste a valid key, or manage billing.`;
      break;
    default:
      headline = "A licence is needed to send from custom addresses.";
  }

  return h(
    "div",
    { class: "card" },
    h("h3", {}, "Billing and licence"),
    h(
      "p",
      { class: "muted" },
      `$${PRICE_PER_ADDRESS_USD} per send-as address per month, for as many addresses as you need. You pay per address (3 addresses = $${monthlyCost(3)}/month).`,
    ),
    h("p", { class: status.kind === "active" || status.kind === "beta" ? "" : "error" }, headline),
    h(
      "p",
      { class: "muted small" },
      "A licence key is checked inside this extension. It holds no email address or mail data, and checking it makes no network request.",
    ),
    h("div", { class: "row" }, key, save),
    error,
    h(
      "div",
      { class: "row", style: "margin-top:8px" },
      link(PAYMENT_LINK_URL, "Buy or change addresses"),
      link(PORTAL_URL, "Manage billing"),
      licence
        ? h(
            "button",
            {
              onclick: async () => {
                await clearLicence(local);
                await render();
              },
            },
            "Remove licence key",
          )
        : null,
      !BILLING_LIVE && !PAYMENT_LINK_URL
        ? h("span", { class: "muted small" }, "Purchase links appear here when billing opens.")
        : null,
    ),
  );
}

// ---- address cards --------------------------------------------------------

function describeTransport(sender: Sender): string {
  const preset = PRESETS.find((p) => p.kind === sender.transport.kind);
  return preset?.label.split(" (")[0] ?? sender.transport.kind;
}

function senderCard(sender: Sender, unlocked: boolean): HTMLElement {
  const out = h("div", { "aria-live": "polite" }, panels.get(sender.id));
  const show = (node: Node) => {
    panels.set(sender.id, node);
    out.replaceChildren(node);
  };
  const busy = async (button: HTMLButtonElement, label: string, work: () => Promise<Node>) => {
    button.disabled = true;
    const original = button.textContent;
    button.textContent = label;
    try {
      show(await work());
    } catch (error) {
      show(
        h(
          "div",
          { class: "result error", role: "alert" },
          error instanceof LockedError
            ? "Unlock first."
            : error instanceof Error
              ? error.message
              : "Something went wrong.",
        ),
      );
    } finally {
      button.disabled = false;
      button.textContent = original;
    }
  };

  const buttons = {
    test: h(
      "button",
      { disabled: !unlocked, onclick: () => void busy(buttons.test, "Testing…", () => testConnection(sender)) },
      "Test connection",
    ),
    mail: h(
      "button",
      { disabled: !unlocked, onclick: () => void busy(buttons.mail, "Sending…", () => sendTest(sender)) },
      "Send test email",
    ),
    dns: h(
      "button",
      { onclick: () => void busy(buttons.dns, "Checking…", () => dnsCheck(sender)) },
      "Check SPF / DKIM / DMARC",
    ),
    filter: h("button", { onclick: () => show(filterPanel(sender)) }, "Gmail filter"),
  };

  return h(
    "div",
    { class: "card" },
    h(
      "div",
      { class: "row" },
      h(
        "div",
        { class: "grow" },
        h("h3", {}, sender.name ? `${sender.name} <${sender.email}>` : sender.email),
        h(
          "p",
          { class: "muted small" },
          `via ${describeTransport(sender)} · copy: ${sender.copy === "bcc" ? "BCC to Gmail + filter" : sender.copy === "imap" ? "IMAP Sent folder" : "none"}`,
        ),
      ),
      sender.verifiedAt
        ? h("span", { class: "badge pass" }, "Verified")
        : h("span", { class: "badge warn" }, "Not tested"),
    ),
    h(
      "div",
      { class: "row", style: "margin-top:10px" },
      buttons.test,
      buttons.mail,
      buttons.dns,
      ...(sender.copy === "bcc" ? [buttons.filter] : []),
      sender.transport.kind === "hosted"
        ? h("a", { href: APP_URL, target: "_blank", rel: "noreferrer" }, "Manage on getsendas.com")
        : h("button", { disabled: !unlocked, onclick: () => void openForm(sender) }, "Edit"),
      // Hosted addresses come from the account (the website); removing them here would undo itself on the next sync.
      sender.transport.kind === "hosted"
        ? null
        : h(
            "button",
            {
              class: "danger",
              onclick: async () => {
                if (!confirm(`Remove ${sender.email}? Its saved key is deleted from this browser.`)) return;
                await deleteSender(local, sender.id);
                if (await vault.isUnlocked()) await vault.remove(sender.id);
                panels.delete(sender.id);
                await render();
              },
            },
            "Remove",
          ),
    ),
    out,
  );
}

async function ensurePermission(sender: Pick<Sender, "transport">): Promise<void> {
  const origins = transportFor(sender).origins(sender);
  if (!origins.length || !chrome.permissions) return;
  if (await chrome.permissions.contains({ origins })) return;
  if (!(await chrome.permissions.request({ origins }))) {
    throw new TransportError(
      `Permission to contact ${origins[0]!.replace("/*", "")} was declined. It's needed to send your mail.`,
    );
  }
}

async function testConnection(sender: Sender): Promise<Node> {
  // Must be a user-gesture handler: ask for permission first.
  await ensurePermission(sender);
  const secret = await vault.get(sender.id);
  if (!secret) throw new TransportError("No saved key for this address. Edit it and enter the key again.");
  try {
    const message = await transportFor(sender).verify(sender, secret, fetchFn);
    await upsertSender(local, { ...sender, verifiedAt: Date.now() });
    return result("pass", message);
  } catch (error) {
    throw error instanceof TransportError ? error : new Error("The connection test failed.");
  }
}

async function sendTest(sender: Sender): Promise<Node> {
  await ensurePermission(sender);
  const outcome = (await chrome.runtime.sendMessage({
    type: "send",
    senderId: sender.id,
    attemptId: `test-${crypto.randomUUID()}`,
    draft: {
      to: [sender.gmailAddress],
      cc: [],
      bcc: [],
      subject: `Send As test: sent as ${sender.email}`,
      html: `<p>This message was sent from <b>${sender.email}</b> through your own ${describeTransport(sender)} setup.</p><p>If you can read it in Gmail, sending works.</p>`,
      text: `This message was sent from ${sender.email} through your own ${describeTransport(sender)} setup.\n\nIf you can read it in Gmail, sending works.`,
    },
  })) as SendOutcome;
  if (!outcome.ok) throw new Error(outcome.message);
  const where =
    outcome.copy === "filed"
      ? "A copy was saved to your Gmail Sent folder."
      : outcome.copy === "failed"
        ? `But the Gmail copy failed: ${outcome.copyError}`
        : "Check your Gmail inbox: it should arrive from your address.";
  return result(outcome.copy === "failed" ? "warn" : "pass", `Test email sent to ${sender.gmailAddress}. ${where}`);
}

async function dnsCheck(sender: Sender): Promise<Node> {
  let smtpHost: string | null = null;
  if (sender.transport.kind === "relay" && (await vault.isUnlocked())) {
    // Ask your own relay which SMTP server it uses, to check SPF against it.
    try {
      await ensurePermission(sender);
      const secret = await vault.get(sender.id);
      const response = await fetchFn(`${relayBase(sender.transport.url)}/v1/info`, {
        headers: { authorization: `Bearer ${secret}` },
        credentials: "omit",
      });
      if (response.ok) smtpHost = ((await response.json()) as { smtpHost?: string }).smtpHost ?? null;
    } catch {
      // The SPF check still runs, just without the SMTP-host comparison.
    }
  }
  const report: DnsReport = await checkDomain({
    domain: domainOf(sender.email),
    smtpHost,
    expectInclude: SPF_INCLUDES[sender.transport.kind],
    dkimSelector: sender.dkimSelector,
  });
  const item = (check: DnsReport["spf"]) =>
    h(
      "li",
      {},
      h(
        "strong",
        { class: check.status },
        `${check.status === "pass" ? "✓" : check.status === "warn" ? "!" : "✗"} ${check.title}`,
      ),
      h("div", { class: "small muted" }, check.detail),
    );
  return h(
    "div",
    { class: "result" },
    h("p", { class: "muted small" }, `DNS for ${report.domain} (checked via Cloudflare DNS-over-HTTPS)`),
    h("ul", { class: "plain" }, item(report.spf), item(report.dkim), item(report.dmarc)),
    h("p", { class: "small muted" }, "Using a custom DKIM selector? Edit the address and enter it."),
  );
}

function result(kind: "pass" | "warn" | "fail", text: string): HTMLElement {
  return h("div", { class: `result ${kind}`, role: "status" }, text);
}

function filterPanel(sender: Sender): HTMLElement {
  return h(
    "div",
    { class: "result" },
    h("p", {}, h("strong", {}, "File the BCC copies in Gmail (one-time, 30 seconds)")),
    h("ol", {}, ...filterSteps(sender.email).map((step) => h("li", {}, step))),
    h(
      "p",
      { class: "small" },
      h(
        "a",
        { href: filterLink(sender.email), target: "_blank", rel: "noreferrer" },
        "Open Gmail's filter dialog, pre-filled",
      ),
      " (if it doesn't open the dialog, follow the steps above).",
    ),
  );
}

// ---- add / edit dialog ----------------------------------------------------

async function openForm(existing?: Sender) {
  const [settings, unlocked, detected] = await Promise.all([
    loadSettings(local),
    vault.isUnlocked(),
    local.get<GmailAccount>("gmailAccount"),
  ]);
  // A new address usually shares the setup (relay / provider + key) of one you already have.
  const base = existing ? undefined : unlocked ? [...settings.senders].reverse().find((s) => s.verifiedAt) : undefined;
  const template = existing ?? base;
  const gmailKnown = existing?.gmailAddress ?? base?.gmailAddress ?? detected?.email ?? "";
  const dialog = h("dialog", { "aria-labelledby": "form-title" });
  const error = h("p", { class: "error small", role: "alert" });
  let fieldCount = 0;
  /** Gives the input an id (if it has none) so its label is programmatically associated. */
  const associate = (input: HTMLElement) => {
    if (!input.id) input.id = `field-${++fieldCount}`;
    return input.id;
  };
  const field = (label: string, input: HTMLElement, hint?: string) => [
    h("label", { for: associate(input) }, label),
    input,
    hint ? h("div", { class: "hint" }, hint) : null,
  ];

  const email = h("input", {
    type: "email",
    value: existing?.email ?? "",
    placeholder: "you@yourbiz.com",
    ...(existing ? { readonly: true } : {}),
    autocomplete: "off",
  });
  const name = h("input", {
    type: "text",
    value: existing?.name ?? base?.name ?? detected?.name ?? "",
    placeholder: "Your Name or Business",
    autocomplete: "off",
  });
  const gmail = h("input", {
    type: "email",
    value: gmailKnown,
    placeholder: "you@gmail.com",
    autocomplete: "off",
  });
  const kind = h(
    "select",
    {},
    ...PRESETS.filter((p) => p.kind !== "hosted").map((p) =>
      h(
        "option",
        { value: p.kind, ...(p.kind === (template?.transport.kind ?? "relay") ? { selected: true } : {}) },
        p.label,
      ),
    ),
  );
  const relayUrl = h("input", {
    type: "url",
    value: template?.transport.kind === "relay" ? template.transport.url : "",
    placeholder: "https://send-as-relay.your-name.workers.dev",
  });
  const mgDomain = h("input", {
    type: "text",
    value: template?.transport.kind === "mailgun" ? template.transport.domain : "",
    placeholder: "mg.yourbiz.com",
  });
  const mgRegion = h(
    "select",
    {},
    h("option", { value: "us" }, "US"),
    h(
      "option",
      {
        value: "eu",
        ...(template?.transport.kind === "mailgun" && template.transport.region === "eu" ? { selected: true } : {}),
      },
      "EU",
    ),
  );
  const secret = h("input", {
    id: "field-secret",
    type: "password",
    autocomplete: "off",
    placeholder: existing ? "Leave blank to keep the saved key" : base ? "Leave blank to reuse the saved key" : "",
  });
  const copy = h(
    "select",
    {},
    h("option", { value: "bcc" }, "BCC to my Gmail + a Gmail filter (recommended)"),
    h("option", { value: "imap" }, "Save into Gmail's Sent folder (IMAP app password, relay only)"),
    h("option", { value: "none" }, "Don't keep a copy"),
  );
  copy.value = template?.copy ?? "bcc";
  const dkim = h("input", {
    type: "text",
    value: existing?.dkimSelector ?? "",
    placeholder: "optional, e.g. selector1",
    autocomplete: "off",
  });

  const hint = h("p", { class: "hint" });
  const relayFields = h(
    "div",
    {},
    ...field("Relay URL", relayUrl, "The address Cloudflare gave your relay after you deployed it."),
    h(
      "p",
      { class: "small" },
      h("a", { href: RELAY_DEPLOY_URL, target: "_blank", rel: "noreferrer" }, "Deploy your own relay"),
      " to your Cloudflare account in one click (free).",
    ),
  );
  const mailgunFields = h("div", {}, ...field("Sending domain", mgDomain), ...field("Region", mgRegion));
  const secretLabel = h("label", { for: "field-secret" });
  const sync = () => {
    const preset = PRESETS.find((p) => p.kind === kind.value)!;
    hint.textContent = preset.hint;
    secretLabel.textContent = preset.secretLabel;
    relayFields.hidden = kind.value !== "relay";
    mailgunFields.hidden = kind.value !== "mailgun";
    ($("option[value=imap]", copy) as HTMLOptionElement).disabled = kind.value !== "relay";
    if (kind.value !== "relay" && copy.value === "imap") copy.value = "bcc";
  };
  kind.addEventListener("change", sync);

  const connection = h(
    "div",
    {},
    ...field("How do you send mail for this address?", kind),
    hint,
    relayFields,
    mailgunFields,
    secretLabel,
    secret,
  );
  const save = h("button", { class: "primary", type: "submit" }, "Test & save");
  const form = h(
    "form",
    {
      method: "dialog",
      onsubmit: async (e: SubmitEvent) => {
        e.preventDefault();
        error.textContent = "";
        try {
          const transport: TransportConfig =
            kind.value === "relay"
              ? { kind: "relay", url: relayBase(relayUrl.value) }
              : kind.value === "mailgun"
                ? { kind: "mailgun", domain: mgDomain.value.trim(), region: mgRegion.value as "us" | "eu" }
                : { kind: kind.value as Exclude<TransportKind, "relay" | "mailgun" | "hosted"> };
          const address = email.value.trim().toLowerCase();
          if (!isEmail(address)) throw new Error("Enter the address you want to send from, like you@yourbiz.com.");
          if (!isEmail(gmail.value.trim()))
            throw new Error("Enter your Gmail address (it receives or stores the Sent copy).");
          if (transport.kind === "mailgun" && !transport.domain) throw new Error("Enter your Mailgun sending domain.");
          const reuse = existing ?? (base?.transport.kind === transport.kind ? base : undefined);
          if (!reuse && !secret.value)
            throw new Error(`Enter your ${PRESETS.find((p) => p.kind === kind.value)!.secretLabel.toLowerCase()}.`);

          const sender: Sender = {
            id: existing?.id ?? crypto.randomUUID(),
            email: address,
            name: name.value.trim().replace(/[\r\n]/g, " "),
            gmailAddress: gmail.value.trim().toLowerCase(),
            transport,
            copy: copy.value as CopyMode,
            dkimSelector: dkim.value.trim().toLowerCase() || undefined,
            verifiedAt: undefined, // set once the connection test below passes
          };
          save.disabled = true;
          save.textContent = "Testing connection…";
          await ensurePermission(sender); // first await keeps the click's user gesture
          if (!(await vault.isUnlocked())) throw new LockedError();
          const key = secret.value.trim() || (reuse ? await vault.get(reuse.id) : undefined);
          if (!key) throw new Error("No saved key for this address. Enter it again.");
          // The connection must work before the address is saved.
          try {
            await transportFor(sender).verify(sender, key, fetchFn);
          } catch (cause) {
            throw new Error(
              `Connection test failed: ${cause instanceof TransportError ? cause.message : "couldn't reach the service."}`,
            );
          }
          sender.verifiedAt = Date.now();
          if (secret.value || !existing) await vault.set(sender.id, key);
          await upsertSender(local, sender);
          panels.set(
            sender.id,
            sender.copy === "bcc"
              ? filterPanel(sender)
              : h("div", { class: "result" }, "Connection works and the address is saved. Run “Send test email” next."),
          );
          dialog.close();
          dialog.remove();
          await render();
        } catch (err) {
          error.textContent =
            err instanceof LockedError
              ? "Unlock with your passphrase first (top of this page)."
              : (err as Error).message;
          save.disabled = false;
          save.textContent = "Test & save";
        }
      },
    },
    h("h2", { id: "form-title", style: "margin-top:0" }, existing ? `Edit ${existing.email}` : "Add a sending address"),
    ...field("Send from", email, "The address recipients will see."),
    ...field("Display name", name),
    ...(gmailKnown ? [] : field("Your Gmail address", gmail, "Open Gmail once and this fills in by itself.")),
    base
      ? h(
          "p",
          { class: "hint" },
          `Same setup as ${base.email}: ${describeTransport(base)}${base.transport.kind === "relay" ? ` at ${new URL(base.transport.url).host}` : ""}. Change it under Advanced.`,
        )
      : null,
    base ? null : connection,
    h(
      "details",
      { class: "advanced", ...(existing ? { open: true } : {}) },
      h("summary", {}, "Advanced"),
      base ? connection : null,
      ...(gmailKnown
        ? field("Your Gmail address", gmail, "Where copies of what you send are delivered or stored.")
        : []),
      ...field(
        "Keep a copy in Gmail",
        copy,
        "BCC is the safest: it needs no Gmail password, only a one-time filter (shown after saving). IMAP needs a Gmail app password, which gives access to your whole mailbox.",
      ),
      ...field("DKIM selector (optional)", dkim, "Only used by the DNS check, when your provider uses a custom one."),
    ),
    error,
    h(
      "div",
      { class: "row", style: "margin-top:16px" },
      save,
      h(
        "button",
        {
          type: "button",
          onclick: () => {
            dialog.close();
            dialog.remove();
          },
        },
        "Cancel",
      ),
    ),
  );
  sync();
  dialog.append(form);
  document.body.append(dialog);
  dialog.showModal();
}

void render();
