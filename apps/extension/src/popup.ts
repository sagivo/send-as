import { loadAccount } from "./core/account";
import { APP_URL, HOSTED_URL, MANUAL_URL } from "./core/presets";
import { loadSettings } from "./core/settings";
import { chromeStore } from "./core/store";
import type { HealthRecord, SignInResult, SyncResult } from "./core/types";
import { MIN_PASSPHRASE, Vault } from "./core/vault";
import { $, h } from "./ui/dom";

/**
 * The whole extension UI for most people: sign in, see who you are and your addresses, and jump to the website,
 * where addresses, DNS, plan and payment are managed. Only local things live here: the login and the passphrase.
 */
const local = chromeStore("local")!;
const vault = new Vault(local, chromeStore("session"));
const app = $("#app");

const openTab = (url: string) => void chrome.tabs.create({ url }).then(() => window.close());
const openOptions = () => void chrome.runtime.openOptionsPage().then(() => window.close());
const HOSTED_ORIGIN = `${new URL(HOSTED_URL).origin}/*`;
// Chrome keeps "identity" in optional_permissions; Firefox only allows it in required permissions
// and rejects passing "identity" to permissions.contains / permissions.request.
const IDENTITY_IS_OPTIONAL = !!chrome.runtime?.getManifest?.().optional_permissions?.includes("identity");
const NEEDED_PERMS: chrome.permissions.Permissions = IDENTITY_IS_OPTIONAL
  ? { permissions: ["identity"], origins: [HOSTED_ORIGIN] }
  : { origins: [HOSTED_ORIGIN] };
let synced = false;
let hasGooglePerm = false;
let planWarning = "";

function header(right?: HTMLElement | null): HTMLElement {
  return h(
    "header",
    { class: "pop-head" },
    h("img", { class: "logo-mark", src: "icons/128.png", alt: "", width: 28, height: 28, "aria-hidden": "true" }),
    h("h1", { class: "pop-title" }, "Send As"),
    right ?? null,
  );
}

function gmailStatus(health: HealthRecord | undefined): Node | null {
  if (!health) return null;
  return health.ok
    ? h("p", { class: "health-bar pass small" }, "✓ Gmail compose hooks: working")
    : h(
        "p",
        { class: "alert alert-danger small", role: "status" },
        `Gmail's layout changed (couldn't find: ${health.missing.join(", ")}). Gmail's own Send still works. Check for an update.`,
      );
}

const errorBanner = (message: string) =>
  message ? h("p", { class: "alert alert-danger", role: "alert" }, message) : null;

function setBusy(button: HTMLButtonElement, label: string) {
  button.disabled = true;
  button.replaceChildren(h("span", { class: "spinner", "aria-hidden": "true" }), label);
}

/** Lock button, or a passphrase row to unlock: the vault is local, so it's managed here. */
function unlockRow(): HTMLElement {
  const input = h("input", {
    type: "password",
    placeholder: "Passphrase",
    autocomplete: "current-password",
    "aria-label": "Passphrase",
  });
  const unlockBtn = h("button", { type: "button", class: "primary" }, "Unlock");
  const submit = async () => {
    setBusy(unlockBtn, "Unlocking…");
    const r = (await chrome.runtime.sendMessage({ type: "unlock", passphrase: input.value })) as {
      ok: boolean;
      message?: string;
    };
    synced = false;
    await render(r.ok ? "" : (r.message ?? "Couldn't unlock."));
  };
  unlockBtn.addEventListener("click", () => void submit());
  input.addEventListener("keydown", (e) => e.key === "Enter" && void submit());
  return h("div", { class: "unlock-row" }, input, unlockBtn);
}

function lockButton(): HTMLElement {
  return h(
    "button",
    {
      type: "button",
      class: "link-btn subtle",
      onclick: async () => {
        await chrome.runtime.sendMessage({ type: "lock" });
        await render();
      },
    },
    "Lock now",
  );
}

/** Google sign-in first. Only requests permissions when not yet granted (avoids closing the popup unnecessarily). */
async function login(): Promise<string> {
  if (chrome.permissions && !hasGooglePerm) {
    try {
      if (!(await chrome.permissions.request(NEEDED_PERMS)))
        return "Send As needs permission for Google sign-in. Try again and choose Allow.";
    } catch {
      return "Couldn't request browser permission for Google sign-in. Reload the extension and try again.";
    }
    hasGooglePerm = true;
  }
  // Runs in the background so it finishes even if the popup closes while Google's window is open.
  // If no passphrase is set or the vault is locked, the session waits in memory until the next step.
  const result = (await chrome.runtime.sendMessage({ type: "signIn" })) as SignInResult;
  if (!result.ok) return result.message ?? "Sign-in didn't complete.";
  return "";
}

/**
 * Shown ONLY after Google sign-in succeeds (when no vault exists yet or the vault is locked).
 * Lets the user create or enter a passphrase to encrypt and save the session locally.
 */
function passphraseStep(email: string, exists: boolean, message = ""): Node[] {
  const pass = h("input", {
    id: "popup-pass",
    type: "password",
    autocomplete: exists ? "current-password" : "new-password",
    placeholder: exists ? "Enter your passphrase" : `At least ${MIN_PASSPHRASE} characters`,
  });
  const again = h("input", {
    id: "popup-pass2",
    type: "password",
    autocomplete: "new-password",
    placeholder: "Repeat passphrase",
  });
  const error = h("p", { class: "alert alert-danger", role: "alert", hidden: !message }, message);
  const showError = (text: string) => {
    error.textContent = text;
    error.hidden = !text;
  };
  const submitLabel = exists ? "Unlock and continue" : "Save and continue";
  const go = h("button", { type: "submit", class: "primary big block" }, submitLabel);

  const form = h(
    "form",
    {
      onsubmit: async (e: SubmitEvent) => {
        e.preventDefault();
        showError("");
        if (!exists && pass.value.length < MIN_PASSPHRASE)
          return showError(`Use at least ${MIN_PASSPHRASE} characters.`);
        if (!exists && pass.value !== again.value) return showError("The passphrases don't match.");
        if (exists && !pass.value) return showError("Enter your passphrase.");
        setBusy(go, exists ? "Unlocking…" : "Saving…");
        const result = (await chrome.runtime.sendMessage({
          type: "completeSignIn",
          passphrase: pass.value,
        })) as SignInResult;
        if (!result.ok) {
          if (result.code === "expired") {
            await render(result.message ?? "Sign-in timed out. Please sign in with Google again.");
            return;
          }
          go.disabled = false;
          go.textContent = submitLabel;
          showError(result.message ?? "Couldn't finish sign-in.");
          return;
        }
        synced = true;
        await render();
      },
    },
    h("div", { class: "field" }, h("label", { for: "popup-pass" }, "Passphrase"), pass),
    exists ? null : h("div", { class: "field" }, h("label", { for: "popup-pass2" }, "Repeat passphrase"), again),
    error,
    h(
      "div",
      { class: "actions" },
      go,
      h(
        "button",
        {
          type: "button",
          class: "ghost block",
          onclick: async () => {
            await chrome.runtime.sendMessage({ type: "cancelSignIn" });
            await render();
          },
        },
        "Cancel",
      ),
    ),
  );
  queueMicrotask(() => pass.focus());

  return [
    header(),
    h(
      "div",
      { class: "who who-verified" },
      h("span", { class: "avatar", "aria-hidden": "true" }, "✓"),
      h(
        "div",
        { class: "grow" },
        h("strong", { class: "user" }, email),
        h("div", { class: "small pass" }, "Signed in with Google"),
      ),
    ),
    h("h2", { class: "pop-heading" }, exists ? "Unlock to finish" : "Create a passphrase"),
    h(
      "p",
      { class: "pop-lead" },
      exists
        ? "Enter your passphrase to encrypt and save your sign-in on this computer."
        : "Keeps your sign-in encrypted on this computer so nobody else using it can send as you. We can't reset it.",
    ),
    form,
  ];
}

function welcome(message: string, manualCount: number, exists: boolean, unlocked: boolean): Node[] {
  const signInBtn = h("button", { type: "button", class: "primary big block" }, "Sign in with Google");
  signInBtn.addEventListener("click", async () => {
    setBusy(signInBtn, "Waiting for Google…");
    await render(await login());
  });

  const manualCard = manualCount
    ? h(
        "div",
        { class: "card manual-card" },
        h(
          "div",
          { class: "row" },
          h(
            "div",
            { class: "grow" },
            h("strong", { class: "small" }, "Manual setup"),
            h(
              "div",
              { class: "muted small" },
              `${manualCount} address${manualCount === 1 ? "" : "es"} · ${unlocked ? "unlocked" : "locked"}`,
            ),
          ),
          unlocked ? lockButton() : null,
          h("button", { type: "button", class: "link-btn", onclick: openOptions }, "Advanced settings"),
        ),
        exists && !unlocked ? unlockRow() : null,
      )
    : null;

  return [
    header(),
    h("h2", { class: "pop-heading" }, "Send from your own address in Gmail"),
    h("p", { class: "pop-lead" }, "Sign in to sync your verified addresses from getsendas.com."),
    errorBanner(message),
    h(
      "div",
      { class: "actions" },
      signInBtn,
      h("button", { type: "button", class: "block", onclick: () => openTab(MANUAL_URL) }, "Set it up manually"),
    ),
    h("p", { class: "hint center" }, "Identity only — we never see or access your Gmail."),
    manualCard,
    h(
      "div",
      { class: "pop-footer center" },
      h(
        "p",
        { class: "small muted" },
        "New here? ",
        h("a", { href: APP_URL, target: "_blank", rel: "noreferrer" }, "Set up your addresses on getsendas.com"),
      ),
      manualCount
        ? null
        : h(
            "p",
            { class: "footer-links" },
            h("button", { type: "button", class: "link-btn subtle", onclick: openOptions }, "Advanced settings"),
          ),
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
            h("span", { class: "addr-email" }, a.email),
            a.ready ? h("span", { class: "badge pass" }, "✓ Ready") : h("span", { class: "badge warn" }, "DNS needed"),
          ),
        ),
      )
    : h("div", { class: "empty-box" }, "No addresses yet. Add them on getsendas.com and they appear here.");

  const unlock = unlocked
    ? null
    : h("div", { class: "unlock-box" }, h("p", { class: "small" }, "Locked — unlock to send from Gmail."), unlockRow());

  const billingAlert = planWarning ? h("p", { class: "alert alert-danger", role: "alert" }, planWarning) : null;

  const refreshBtn = unlocked
    ? h(
        "button",
        {
          type: "button",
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
    header(refreshBtn),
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
      unlocked ? h("span", { class: "badge pass" }, "Unlocked") : h("span", { class: "badge warn" }, "Locked"),
    ),
    errorBanner(message),
    billingAlert,
    unlock,
    list,
    h(
      "div",
      { class: "actions" },
      readyCount > 0
        ? h(
            "button",
            { type: "button", class: "primary block", onclick: () => openTab("https://mail.google.com/") },
            "Open Gmail ↗",
          )
        : null,
      h(
        "button",
        { type: "button", class: readyCount > 0 ? "block" : "primary block", onclick: () => openTab(APP_URL) },
        addresses.length ? "Manage addresses and billing ↗" : "Set up your addresses ↗",
      ),
    ),
    h(
      "div",
      { class: "pop-footer" },
      h(
        "p",
        { class: "footer-links" },
        h(
          "button",
          {
            type: "button",
            class: "link-btn subtle",
            onclick: async () => {
              planWarning = "";
              await chrome.runtime.sendMessage({ type: "signOut" });
              await render();
            },
          },
          "Sign out",
        ),
        unlocked ? lockButton() : null,
        h("button", { type: "button", class: "link-btn subtle", onclick: openOptions }, "Advanced"),
      ),
    ),
  ].filter((n): n is HTMLElement => !!n);
}

async function render(message = "") {
  const [settings, account, exists, unlocked, health, perm, pending] = await Promise.all([
    loadSettings(local),
    loadAccount(local),
    vault.exists(),
    vault.isUnlocked(),
    local.get<HealthRecord>("health"),
    chrome.permissions?.contains(NEEDED_PERMS).catch(() => false) ?? Promise.resolve(true),
    chrome.runtime.sendMessage({ type: "pendingSignIn" }).catch(() => ({ email: null })) as Promise<{
      email: string | null;
    }>,
  ]);
  hasGooglePerm = perm;
  const status = gmailStatus(health);

  // If the user already unlocked the vault elsewhere while a sign-in was pending, finish saving it immediately.
  if (pending?.email && unlocked) {
    const done = (await chrome.runtime.sendMessage({ type: "completeSignIn", passphrase: "" })) as SignInResult;
    if (done.ok) {
      synced = true;
      await render(message);
      return;
    }
  }

  // After Google sign-in, ask for a passphrase to encrypt and save the session locally.
  if (pending?.email) {
    app.replaceChildren(...passphraseStep(pending.email, exists, message));
    return;
  }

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
    } else if (result.code === "expired") await render(result.message ?? "Please sign in again.");
    else if (result.code === "offline")
      await render(message || "Couldn't reach Send As. Showing the last known addresses.");
  }
}

void render();
