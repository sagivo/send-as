import { loadAccount } from "./core/account";
import { APP_URL, HOSTED_URL, MANUAL_URL } from "./core/presets";
import { loadSettings } from "./core/settings";
import { chromeStore } from "./core/store";
import type { HealthRecord, SyncResult } from "./core/types";
import { MIN_PASSPHRASE, Vault } from "./core/vault";
import { $, h } from "./ui/dom";

/**
 * The whole extension UI for most people: log in, see who you are and your addresses, and links to the website,
 * where addresses, DNS, plan and payment are managed. Only local things live here: the passphrase and the login.
 */
const local = chromeStore("local")!;
const vault = new Vault(local, chromeStore("session"));
const app = $("#app");

const openTab = (url: string) => void chrome.tabs.create({ url }).then(() => window.close());
const openOptions = () => void chrome.runtime.openOptionsPage().then(() => window.close());
const NEEDED_PERMS = { permissions: ["identity" as const], origins: [`${new URL(HOSTED_URL).origin}/*`] };
let synced = false;
let hasGooglePerm = false;
let planWarning = "";

function header(): HTMLElement {
  return h(
    "header",
    { class: "pop-head" },
    h("span", { class: "logo", "aria-hidden": "true" }, "✉"),
    h("h1", { class: "pop-title" }, "Send As"),
  );
}

function gmailStatus(health: HealthRecord | undefined): Node | null {
  if (!health) return null;
  return health.ok
    ? h("p", { class: "pass small" }, "✓ Gmail compose hooks: working")
    : h(
        "p",
        { class: "fail small", role: "status" },
        `Gmail's layout changed (couldn't find: ${health.missing.join(", ")}). Gmail's own Send still works. Check for an update.`,
      );
}

/** Lock now, or a passphrase field to unlock: the vault is local, so it's managed here. */
function vaultControls(unlocked: boolean): HTMLElement {
  if (unlocked)
    return h(
      "button",
      {
        class: "link-btn",
        onclick: async () => {
          await chrome.runtime.sendMessage({ type: "lock" });
          await render();
        },
      },
      "Lock now",
    );
  const input = h("input", {
    type: "password",
    placeholder: "Passphrase",
    autocomplete: "current-password",
    "aria-label": "Passphrase",
  });
  const submit = async () => {
    const r = (await chrome.runtime.sendMessage({ type: "unlock", passphrase: input.value })) as {
      ok: boolean;
      message?: string;
    };
    synced = false;
    await render(r.ok ? "" : (r.message ?? "Couldn't unlock."));
  };
  input.addEventListener("keydown", (e) => e.key === "Enter" && void submit());
  return h("div", { class: "row" }, input, h("button", { class: "primary", onclick: () => void submit() }, "Unlock"));
}

const errorLine = (message: string) => (message ? h("p", { class: "error small", role: "alert" }, message) : null);

/** Google sign-in. Only prompts for permissions when not yet granted (avoids Chrome closing the popup unnecessarily). */
async function login(prepare?: () => Promise<void>): Promise<string> {
  if (chrome.permissions && !hasGooglePerm) {
    if (!(await chrome.permissions.request(NEEDED_PERMS)))
      return "Send As needs permission for Google sign-in. Try again and choose Allow.";
    hasGooglePerm = true;
  }
  await prepare?.();
  // The sign-in runs in the background, so it finishes even if this popup closes while Google's window is open.
  const result = (await chrome.runtime.sendMessage({ type: "signIn" })) as { ok: boolean; message?: string };
  return result.ok ? "" : (result.message ?? "Sign-in didn't complete.");
}

/** Passphrase first (create or unlock), then Google: the session token is only ever stored encrypted. */
function passphraseStep(exists: boolean, message = ""): Node[] {
  const pass = h("input", {
    type: "password",
    autocomplete: exists ? "current-password" : "new-password",
    "aria-label": "Passphrase",
    placeholder: "Passphrase",
  });
  const again = h("input", {
    type: "password",
    autocomplete: "new-password",
    "aria-label": "Repeat passphrase",
    placeholder: "Repeat passphrase",
  });
  const error = h("p", { class: "error small", role: "alert" }, message);
  const go = h("button", { class: "primary big block" }, "Continue with Google");
  const submit = async () => {
    error.textContent = "";
    if (!exists && pass.value.length < MIN_PASSPHRASE)
      return void (error.textContent = `Use at least ${MIN_PASSPHRASE} characters.`);
    if (!exists && pass.value !== again.value) return void (error.textContent = "The passphrases don't match.");
    go.disabled = true;
    go.textContent = "Waiting for Google…";
    let failure = "";
    try {
      failure = await login(async () => {
        if (!exists) return vault.create(pass.value);
        const r = (await chrome.runtime.sendMessage({ type: "unlock", passphrase: pass.value })) as {
          ok: boolean;
          message?: string;
        };
        if (!r.ok) throw new Error(r.message ?? "Couldn't unlock.");
      });
    } catch (e) {
      failure = (e as Error).message;
    }
    await render(failure);
  };
  go.addEventListener("click", () => void submit());
  for (const input of [pass, again]) input.addEventListener("keydown", (e) => e.key === "Enter" && void submit());
  queueMicrotask(() => pass.focus());
  return [
    header(),
    h(
      "p",
      { class: "muted small" },
      exists
        ? "Enter your passphrase. It unlocks your sign-in on this computer."
        : "Choose a passphrase. It keeps your sign-in encrypted on this computer, so nobody else using it can send as you. We can't reset it.",
    ),
    pass,
    exists ? null : again,
    error,
    go,
    h("button", { class: "link-btn", onclick: () => void render() }, "Back"),
  ].filter((n): n is HTMLElement => !!n);
}

function welcome(message: string, manualCount: number, exists: boolean, unlocked: boolean): Node[] {
  const loginButton = h("button", { class: "primary big block" }, "Log in with Google");
  loginButton.addEventListener("click", async () => {
    if (!unlocked) return void app.replaceChildren(...passphraseStep(exists));
    loginButton.disabled = true;
    loginButton.textContent = "Waiting for Google…";
    await render(await login());
  });
  return [
    header(),
    h("p", { class: "muted" }, "Send from your own address in Gmail."),
    errorLine(message),
    loginButton,
    h("button", { class: "block", onclick: () => openTab(MANUAL_URL) }, "Set it up manually"),
    h(
      "p",
      { class: "hint" },
      "New here? ",
      h("a", { href: APP_URL, target: "_blank", rel: "noreferrer" }, "Set up your addresses on getsendas.com"),
      " first, then log in here.",
    ),
    manualCount
      ? h(
          "div",
          { class: "manual" },
          h(
            "p",
            { class: "small" },
            `${manualCount} address${manualCount === 1 ? "" : "es"} set up manually · ${unlocked ? "unlocked" : "locked"} · `,
            h("button", { class: "link-btn", onclick: openOptions }, "Advanced settings"),
          ),
          exists ? vaultControls(unlocked) : null,
        )
      : h(
          "p",
          { class: "small center" },
          h("button", { class: "link-btn", onclick: openOptions }, "Advanced settings"),
        ),
  ].filter((n): n is HTMLElement => !!n);
}

function signedIn(
  email: string,
  addresses: { email: string; ready: boolean }[],
  unlocked: boolean,
  message: string,
): Node[] {
  const readyCount = addresses.filter((a) => a.ready).length;
  const list = addresses.length
    ? h(
        "ul",
        { class: "plain addr-list", "aria-label": "Your addresses" },
        ...addresses.map((a) =>
          h(
            "li",
            {},
            h("span", { class: a.ready ? "pass" : "warn", "aria-hidden": "true" }, a.ready ? "✓" : "…"),
            ` ${a.email}`,
            a.ready ? null : h("span", { class: "muted small" }, " (DNS needed)"),
          ),
        ),
      )
    : h("p", { class: "muted small" }, "No addresses yet. Add them on the website and they appear here.");

  const unlock = unlocked
    ? null
    : h("div", {}, h("p", { class: "warn small" }, "Locked: unlock to send from Gmail."), vaultControls(false));

  const billingAlert = planWarning ? h("p", { class: "error small", role: "alert" }, planWarning) : null;

  const refreshBtn = unlocked
    ? h(
        "button",
        {
          class: "link-btn",
          onclick: async () => {
            synced = false;
            await render();
          },
        },
        "Refresh",
      )
    : null;

  return [
    header(),
    h(
      "div",
      { class: "who" },
      h("span", { class: "avatar", "aria-hidden": "true" }, email.slice(0, 1).toUpperCase()),
      h(
        "div",
        { class: "grow" },
        h("strong", { class: "user" }, email),
        h("div", { class: "muted small" }, "Signed in"),
      ),
      refreshBtn,
    ),
    errorLine(message),
    billingAlert,
    unlock,
    list,
    readyCount > 0
      ? h("button", { class: "primary block", onclick: () => openTab("https://mail.google.com/") }, "Open Gmail ↗")
      : null,
    h(
      "button",
      { class: readyCount > 0 ? "block" : "primary block", onclick: () => openTab(APP_URL) },
      addresses.length ? "Manage addresses and billing ↗" : "Set up your addresses ↗",
    ),
    h(
      "p",
      { class: "small center footer-links" },
      h(
        "button",
        {
          class: "link-btn",
          onclick: async () => {
            planWarning = "";
            await chrome.runtime.sendMessage({ type: "signOut" });
            await render();
          },
        },
        "Sign out",
      ),
      unlocked ? vaultControls(true) : null,
      h("button", { class: "link-btn", onclick: openOptions }, "Advanced"),
    ),
  ].filter((n): n is HTMLElement => !!n);
}

async function render(message = "") {
  const [settings, account, exists, unlocked, health, perm] = await Promise.all([
    loadSettings(local),
    loadAccount(local),
    vault.exists(),
    vault.isUnlocked(),
    local.get<HealthRecord>("health"),
    chrome.permissions?.contains(NEEDED_PERMS).catch(() => false) ?? Promise.resolve(true),
  ]);
  hasGooglePerm = perm;
  const status = gmailStatus(health);
  if (!account) {
    const manual = settings.senders.filter((s) => s.transport.kind !== "hosted").length;
    app.replaceChildren(...welcome(message, manual, exists, unlocked), ...(status ? [status] : []));
    return;
  }
  const hosted = settings.senders
    .filter((s) => s.transport.kind === "hosted")
    .map((s) => ({ email: s.email, ready: !!s.verifiedAt }));
  app.replaceChildren(...signedIn(account.email, hosted, unlocked, message), ...(status ? [status] : []));

  // Refresh from the account once per opening (addresses are managed on the website).
  if (unlocked && !synced) {
    synced = true;
    const result = (await chrome.runtime.sendMessage({ type: "sync" })) as SyncResult;
    if (result.ok) {
      planWarning =
        result.plan.status === "past_due" || result.plan.status === "unpaid"
          ? "Billing needs attention — update your payment method on getsendas.com/app."
          : "";
      await render(message);
    } else if (result.code === "expired") await render(result.message ?? "Please log in again.");
    else if (result.code === "offline")
      await render(message || "Couldn't reach Send As. Showing the last known addresses.");
  }
}

void render();
