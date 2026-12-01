import { addHostedSender, hostedSenders, loadAccount, saveSession, SESSION_SECRET_ID, signOut } from "./core/account";
import {
  checkDomain,
  describeRecord,
  getAccount,
  isSubscribed,
  openPortal,
  startCheckout,
  type AccountState,
  type DomainState,
} from "./core/hosted-api";
import { isEmail } from "./core/mime";
import { filterLink, HOSTED_URL, MANUAL_URL, PRICE_PER_ADDRESS } from "./core/presets";
import { loadSettings } from "./core/settings";
import { chromeStore } from "./core/store";
import { TransportError } from "./core/transports";
import { domainOf, type GmailAccount, type Sender, type SendOutcome } from "./core/types";
import { MIN_PASSPHRASE, Vault, WrongPassphraseError } from "./core/vault";
import { $, h } from "./ui/dom";

const local = chromeStore("local")!;
const vault = new Vault(local, chromeStore("session"));
const app = $("#app");
const fetchFn = globalThis.fetch.bind(globalThis);
const money = (n: number) => `$${n * PRICE_PER_ADDRESS}`;
const plural = (n: number) => `${n} address${n === 1 ? "" : "es"}`;

/** A fresh Google sign-in waiting for the vault (so the token can be stored encrypted). Memory only. */
let pending: { token: string; email: string } | null = null;
let quantity = 1;
let notice: { kind: "error" | "pass"; text: string } | null = null;
/** The DNS check for the address being added, kept across re-renders. */
let dns: { email: string; name: string; state: DomainState } | null = null;
let dnsTimer: ReturnType<typeof setInterval> | undefined;

const STEPS = ["Sign in", "Addresses", "Payment", "Set up"];

function shell(step: number, ...body: (Node | null)[]): void {
  clearInterval(dnsTimer);
  const flash = notice;
  notice = null;
  const nodes = [
    h(
      "header",
      { class: "brand-row" },
      h("span", { class: "logo", "aria-hidden": "true" }, "✉"),
      h("strong", {}, "Send As"),
    ),
    step > 0
      ? h(
          "ol",
          { class: "steps", "aria-label": "Progress" },
          ...STEPS.map((label, i) =>
            h(
              "li",
              {
                class: i + 1 < step ? "done" : i + 1 === step ? "current" : "",
                ...(i + 1 === step ? { "aria-current": "step" } : {}),
              },
              h("span", { class: "dot" }, i + 1 < step ? "✓" : String(i + 1)),
              label,
            ),
          ),
        )
      : null,
    flash ? h("p", { class: `banner ${flash.kind === "error" ? "error" : "pass"}`, role: "alert" }, flash.text) : null,
    ...body,
  ];
  app.replaceChildren(...nodes.filter((n): n is Node => !!n));
  ($("h1", app) as HTMLElement | null)?.focus();
}

const title = (text: string, sub?: string) => [
  h("h1", { class: "hero", tabindex: "-1" }, text),
  sub ? h("p", { class: "lead" }, sub) : null,
];

async function busy(button: HTMLButtonElement, label: string, work: () => Promise<void>) {
  const original = button.textContent;
  button.disabled = true;
  button.textContent = label;
  try {
    await work();
  } catch (error) {
    notice = { kind: "error", text: error instanceof Error ? error.message : "Something went wrong. Try again." };
    await route();
  } finally {
    if (button.isConnected) {
      button.disabled = false;
      button.textContent = original;
    }
  }
}

// ---- 1 · sign in --------------------------------------------------------------

function signInScreen(): void {
  const button = h(
    "button",
    {
      class: "primary big",
      onclick: () =>
        void busy(button, "Opening Google…", async () => {
          // First await keeps the click's user gesture for the permission prompt.
          const needed = { permissions: ["identity" as const], origins: [`${new URL(HOSTED_URL).origin}/*`] };
          if (chrome.permissions && !(await chrome.permissions.request(needed)))
            throw new Error("Send As needs permission for Google sign-in and its relay. You can try again.");
          const { signInWithGoogle } = await import("./core/hosted-auth");
          pending = await signInWithGoogle();
          await route();
        }),
    },
    "Continue with Google",
  );
  shell(
    0,
    h(
      "div",
      { class: "hero-card" },
      ...title(
        "Send from your own address, right inside Gmail",
        "Sign in, pick how many addresses you need, and we handle the rest. About two minutes.",
      ),
      button,
      h(
        "p",
        { class: "hint" },
        "Google only tells us which account you are. We never see your inbox, and we can't read, send or change anything in Gmail.",
      ),
    ),
    h(
      "p",
      { class: "center" },
      "Rather run it yourself, with no account? ",
      h("a", { href: MANUAL_URL, target: "_blank", rel: "noreferrer" }, "Set it up manually"),
    ),
  );
}

// ---- secure (passphrase) ---------------------------------------------------------

function secureScreen(exists: boolean): void {
  const error = h("p", { class: "error small", role: "alert" });
  const pass = h("input", {
    id: "pass",
    type: "password",
    autocomplete: exists ? "current-password" : "new-password",
  });
  const again = h("input", { id: "pass2", type: "password", autocomplete: "new-password" });
  const go = h("button", { class: "primary big" }, exists ? "Unlock" : "Create passphrase");
  const submit = async () => {
    error.textContent = "";
    try {
      if (exists) await vault.unlock(pass.value);
      else {
        if (pass.value !== again.value) throw new Error("The passphrases don't match.");
        await vault.create(pass.value);
      }
      await route();
    } catch (e) {
      error.textContent = e instanceof WrongPassphraseError ? e.message : (e as Error).message;
    }
  };
  go.addEventListener("click", () => void submit());
  for (const input of [pass, again]) input.addEventListener("keydown", (e) => e.key === "Enter" && void submit());
  shell(
    1,
    h(
      "div",
      { class: "card pad" },
      ...title(
        exists ? "Welcome back. Unlock Send As" : "Protect your account with a passphrase",
        exists
          ? "Your passphrase unlocks your sending credentials in this browser."
          : "It encrypts your sign-in on this device so no one with access to your computer can send as you. We can't reset it, so keep it somewhere safe.",
      ),
      h("label", { for: "pass" }, "Passphrase"),
      pass,
      exists ? null : h("div", { class: "hint" }, `At least ${MIN_PASSPHRASE} characters.`),
      ...(exists ? [] : [h("label", { for: "pass2" }, "Repeat passphrase"), again]),
      error,
      h("div", { class: "actions" }, go),
    ),
  );
  pass.focus();
}

// ---- 2 · how many addresses ------------------------------------------------------

function quantityScreen(email: string): void {
  const count = h("output", { class: "qty-value", "aria-live": "polite" }, String(quantity));
  const total = h("p", { class: "total" });
  const sync = () => {
    count.textContent = String(quantity);
    total.replaceChildren(h("strong", {}, `${money(quantity)} per month`), ` for ${plural(quantity)}`);
  };
  const step = (delta: number) => () => {
    quantity = Math.min(50, Math.max(1, quantity + delta));
    sync();
  };
  const pay = h("button", { class: "primary big" }, "Continue to payment");
  pay.addEventListener(
    "click",
    () =>
      void busy(pay, "Opening Stripe…", async () => {
        const { token } = await session();
        const { url } = await startCheckout(fetchFn, token, quantity, chrome.identity.getRedirectURL());
        await runCheckout(url);
      }),
  );
  shell(
    2,
    h(
      "div",
      { class: "card pad" },
      ...title(
        "How many email addresses do you want to send from?",
        `Each one costs $${PRICE_PER_ADDRESS} a month. For example you@yourbiz.com, sales@yourbiz.com and hello@otherbiz.com are three. You can change this any time.`,
      ),
      h(
        "div",
        { class: "qty" },
        h("button", { class: "round", "aria-label": "One fewer address", onclick: step(-1) }, "−"),
        h("div", { class: "qty-box" }, count, h("span", { class: "muted" }, "addresses")),
        h("button", { class: "round", "aria-label": "One more address", onclick: step(1) }, "+"),
      ),
      total,
      h("div", { class: "actions" }, pay),
      h(
        "p",
        { class: "hint center" },
        `Signed in as ${email}. You'll pay securely on Stripe, then come straight back here.`,
      ),
    ),
  );
  sync();
}

/** Stripe in a browser-managed window; it ends when Stripe redirects to this extension's redirect URL. */
async function runCheckout(url: string): Promise<void> {
  let outcome: "paid" | "cancelled" | "closed" = "closed";
  try {
    const back = await chrome.identity.launchWebAuthFlow({ url, interactive: true });
    outcome = back?.includes("/billing/success") ? "paid" : "cancelled";
  } catch {
    outcome = "closed"; // the user closed the window, or it never redirected: check the account anyway
  }
  if (outcome === "cancelled")
    notice = { kind: "error", text: "No payment was made. Pick your addresses again when you're ready." };
  await route(outcome !== "cancelled");
}

function confirmingScreen(): void {
  shell(
    3,
    h(
      "div",
      { class: "card pad center" },
      ...title("Confirming your payment…", "This usually takes a few seconds."),
      h("div", { class: "spinner", "aria-hidden": "true" }),
    ),
  );
}

// ---- 4 · set up each address -----------------------------------------------------

function configureScreen(account: AccountState, token: string, senders: Sender[], gmail: string, name: string): void {
  const total = account.billing.quantity;
  const index = senders.length + 1;
  const error = h("p", { class: "error small", role: "alert" });
  const email = h("input", {
    id: "email",
    type: "email",
    placeholder: "you@yourbiz.com",
    autocomplete: "off",
    value: dns?.email ?? "",
  });
  const display = h("input", {
    id: "name",
    type: "text",
    placeholder: "Your name or business",
    autocomplete: "off",
    value: dns?.name ?? name,
  });
  const go = h("button", { class: "primary big" }, "Continue");

  const finish = async (address: string, label: string) => {
    await addHostedSender(local, vault, { email: address, name: label, gmailAddress: gmail }, token);
    dns = null;
    await route();
  };
  const verify = async (address: string, label: string): Promise<boolean> => {
    const state = await checkDomain(fetchFn, token, domainOf(address));
    if (state.status === "verified") {
      await finish(address, label);
      return true;
    }
    dns = { email: address, name: label, state };
    return false;
  };

  const submit = () =>
    void busy(go, "Checking your domain…", async () => {
      error.textContent = "";
      const address = email.value.trim().toLowerCase();
      if (!isEmail(address))
        return void (error.textContent = "Enter the address you want to send from, like you@yourbiz.com.");
      if (senders.some((s) => s.email === address)) return void (error.textContent = "You've already added that one.");
      if (!(await verify(address, display.value.trim()))) await route();
    });
  go.addEventListener("click", submit);
  email.addEventListener("keydown", (e) => e.key === "Enter" && submit());

  const form = h(
    "div",
    { class: "card pad" },
    h("p", { class: "eyebrow" }, `Address ${index} of ${total}`),
    ...title(
      "Which address should I send from?",
      `Mail will arrive from this address, and replies come back to your usual inbox (${gmail}).`,
    ),
    h("label", { for: "email" }, "Email address"),
    email,
    h("label", { for: "name" }, "Name people see"),
    display,
    h("div", { class: "hint" }, "Shown as “Name <you@yourbiz.com>”. Leave it blank to show only the address."),
    error,
    h("div", { class: "actions" }, go),
  );

  const done = senders.length
    ? h(
        "ul",
        { class: "plain done-list" },
        ...senders.map((s) => h("li", {}, h("span", { class: "pass" }, "✓ "), s.email)),
      )
    : null;
  shell(4, done, dns ? dnsPanel(dns, token, verify) : form);
  if (!dns) email.focus();
}

/** Plain-language DNS instructions: copyable records, auto re-check while the tab is open. */
function dnsPanel(
  pendingDns: NonNullable<typeof dns>,
  token: string,
  verify: (address: string, label: string) => Promise<boolean>,
): HTMLElement {
  const domain = domainOf(pendingDns.email);
  const status = h("p", { class: "hint", "aria-live": "polite" }, "We re-check automatically every few seconds.");
  const check = h("button", { class: "primary big" }, "I've added them, check now");
  const run = async () => {
    try {
      if (!(await verify(pendingDns.email, pendingDns.name)))
        status.textContent = `Not visible yet. DNS can take a few minutes. Last checked ${new Date().toLocaleTimeString()}.`;
    } catch (e) {
      status.textContent = e instanceof TransportError ? e.message : "Couldn't check just now. We'll try again.";
    }
  };
  check.addEventListener("click", () => void busy(check, "Checking…", run));
  dnsTimer = setInterval(() => void run(), 10_000);
  const rows = pendingDns.state.records.map((r) =>
    h(
      "tr",
      {},
      h("td", {}, r.type ?? ""),
      h("td", {}, h("code", {}, r.name ?? "")),
      h("td", {}, h("code", {}, `${r.priority ? `${r.priority} ` : ""}${r.value ?? ""}`)),
      h(
        "td",
        {},
        h(
          "button",
          {
            class: "small-btn",
            onclick: async (e: MouseEvent) => {
              await navigator.clipboard.writeText(r.value ?? describeRecord(r));
              (e.target as HTMLButtonElement).textContent = "Copied";
            },
          },
          "Copy value",
        ),
      ),
    ),
  );
  return h(
    "div",
    { class: "card pad" },
    h("p", { class: "eyebrow" }, "One quick step"),
    ...title(
      `Prove you own ${domain}`,
      `So nobody can send as your domain but you, add these records where you manage ${domain} (GoDaddy, Cloudflare, Namecheap, your hosting panel…). It takes about two minutes.`,
    ),
    h(
      "div",
      { class: "table-wrap" },
      h(
        "table",
        {},
        h("thead", {}, h("tr", {}, h("th", {}, "Type"), h("th", {}, "Name"), h("th", {}, "Value"), h("th", {}))),
        h("tbody", {}, ...rows),
      ),
    ),
    h("div", { class: "actions" }, check),
    status,
    h(
      "p",
      { class: "small" },
      h(
        "a",
        { href: "https://getsendas.com/docs/hosted", target: "_blank", rel: "noreferrer" },
        "Where do I add DNS records?",
      ),
      " · ",
      h(
        "button",
        {
          class: "link-btn",
          onclick: () => {
            dns = null;
            void route();
          },
        },
        "Use a different address",
      ),
    ),
  );
}

// ---- done / manage ---------------------------------------------------------------

function dashboardScreen(account: AccountState, token: string, senders: Sender[]): void {
  const tests = new Map<string, HTMLElement>();
  const row = (s: Sender) => {
    const out = h("span", { class: "small", "aria-live": "polite" });
    tests.set(s.id, out);
    const test = h("button", { class: "small-btn" }, "Send me a test");
    test.addEventListener(
      "click",
      () =>
        void busy(test, "Sending…", async () => {
          const outcome = (await chrome.runtime.sendMessage({
            type: "send",
            senderId: s.id,
            attemptId: `test-${crypto.randomUUID()}`,
            draft: {
              to: [s.gmailAddress],
              cc: [],
              bcc: [],
              subject: `Send As is ready: sent as ${s.email}`,
              html: `<p>This came from <b>${s.email}</b> through Send As. You're all set.</p>`,
              text: `This came from ${s.email} through Send As. You're all set.`,
            },
          })) as SendOutcome;
          out.className = `small ${outcome.ok ? "pass" : "error"}`;
          out.textContent = outcome.ok ? `Sent to ${s.gmailAddress}. Check your inbox.` : outcome.message;
        }),
    );
    return h(
      "li",
      { class: "addr" },
      h(
        "div",
        { class: "grow" },
        h("strong", {}, s.email),
        h("div", { class: "muted small" }, s.name || "No display name"),
      ),
      test,
      out,
    );
  };
  const portal = h("button", {}, "Manage billing");
  portal.addEventListener(
    "click",
    () =>
      void busy(portal, "Opening…", async () => {
        const { url } = await openPortal(fetchFn, token, chrome.identity.getRedirectURL());
        await chrome.identity.launchWebAuthFlow({ url, interactive: true }).catch(() => undefined);
        await route();
      }),
  );
  shell(
    5,
    h(
      "div",
      { class: "card pad" },
      h("p", { class: "eyebrow pass" }, "✓ You're all set"),
      ...title(
        "Open Gmail and start a new message",
        "Choose the address you want in the new “From” bar above your message, then send as usual.",
      ),
      h("ul", { class: "plain" }, ...senders.map(row)),
      h(
        "div",
        { class: "actions" },
        h(
          "a",
          { class: "btn primary big", href: "https://mail.google.com/", target: "_blank", rel: "noreferrer" },
          "Open Gmail",
        ),
      ),
    ),
    h(
      "div",
      { class: "card pad" },
      h("h3", {}, "One optional thing: tidy your Sent copies"),
      h(
        "p",
        { class: "muted" },
        "Each message is also delivered to your Gmail as a copy. A one-time filter files it neatly.",
      ),
      h(
        "ul",
        { class: "plain" },
        ...senders.map((s) =>
          h(
            "li",
            {},
            h(
              "a",
              { href: filterLink(s.email), target: "_blank", rel: "noreferrer" },
              `Create the filter for ${s.email}`,
            ),
          ),
        ),
      ),
    ),
    h(
      "div",
      { class: "card pad" },
      h("h3", {}, "Your plan"),
      h(
        "p",
        {},
        `${plural(account.billing.quantity)} · ${money(account.billing.quantity)} a month · signed in as ${account.email}`,
      ),
      h(
        "div",
        { class: "row" },
        portal,
        h(
          "button",
          {
            onclick: async () => {
              if (
                !confirm(
                  "Sign out of Send As on this browser? Your addresses stay, but sending stops until you sign in again.",
                )
              )
                return;
              await signOut(local, vault);
              await route();
            },
          },
          "Sign out",
        ),
      ),
    ),
  );
}

// ---- routing -----------------------------------------------------------------------

async function session(): Promise<{ token: string; email: string }> {
  const [token, account] = await Promise.all([vault.get(SESSION_SECRET_ID), loadAccount(local)]);
  if (!token || !account) throw new TransportError("Please sign in again.", false, "auth");
  return { token, email: account.email };
}

/** Decides what the user needs to do next from real state (vault, relay account), so reloads resume anywhere. */
async function route(awaitPayment = false): Promise<void> {
  const [exists, unlocked, account] = await Promise.all([vault.exists(), vault.isUnlocked(), loadAccount(local)]);
  if (!account && !pending) return signInScreen();
  if (!unlocked) return secureScreen(exists);
  if (pending) {
    await saveSession(local, vault, pending.email, pending.token);
    pending = null;
  }
  let token: string, email: string;
  try {
    ({ token, email } = await session());
  } catch {
    return signInScreen();
  }
  let state: AccountState;
  try {
    state = await getAccount(fetchFn, token);
    if (awaitPayment) {
      confirmingScreen();
      for (let i = 0; i < 20 && !isSubscribed(state); i++) {
        await new Promise((r) => setTimeout(r, 2000));
        state = await getAccount(fetchFn, token);
      }
    }
  } catch (e) {
    if (e instanceof TransportError && e.stage === "auth") {
      notice = { kind: "error", text: e.message };
      await signOut(local, vault);
      return signInScreen();
    }
    notice = { kind: "error", text: e instanceof Error ? e.message : "Couldn't reach Send As." };
    return signInScreen();
  }
  if (!isSubscribed(state)) return quantityScreen(email);
  const settings = await loadSettings(local);
  const senders = hostedSenders(settings.senders);
  const detected = await local.get<GmailAccount>("gmailAccount");
  if (senders.length < state.billing.quantity)
    return configureScreen(state, token, senders, detected?.email ?? email, detected?.name ?? "");
  dashboardScreen(state, token, senders);
}

void route();
