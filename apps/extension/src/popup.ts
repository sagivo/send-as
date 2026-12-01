import { loadAccount } from "./core/account";
import { MANUAL_URL } from "./core/presets";
import { loadSettings } from "./core/settings";
import { chromeStore } from "./core/store";
import type { HealthRecord } from "./core/types";
import { Vault } from "./core/vault";
import { $, h } from "./ui/dom";

const local = chromeStore("local")!;
const vault = new Vault(local, chromeStore("session"));
const app = $("#app");

const openTab = (url: string) => void chrome.tabs.create({ url }).then(() => window.close());
const openApp = () => openTab(chrome.runtime.getURL("app.html"));

function gmailStatus(health: HealthRecord | undefined): Node {
  if (!health) return h("p", { class: "muted small" }, "Open Gmail and start a message to check the connection.");
  return health.ok
    ? h("p", { class: "pass small" }, "✓ Gmail compose hooks: working")
    : h(
        "p",
        { class: "fail small" },
        `Gmail's layout changed (couldn't find: ${health.missing.join(", ")}). Gmail's own Send still works. Check for an update.`,
      );
}

/** First run: sign in is the first button; the self-hosted route is the quieter second one. */
function welcome(): Node[] {
  return [
    h("h1", { class: "pop-title" }, "Send As"),
    h("p", { class: "muted" }, "Send from your own address in Gmail."),
    h("button", { class: "primary big block", onclick: openApp }, "Log in with Google"),
    h("button", { class: "block", onclick: () => openTab(MANUAL_URL) }, "Set it up manually (no account)"),
    h(
      "p",
      { class: "hint" },
      "Logging in is the easy way: we handle sending for $5 per address per month. Manual setup is free and runs on your own accounts.",
    ),
  ];
}

async function render(message = "") {
  const [settings, account, exists, unlocked, health] = await Promise.all([
    loadSettings(local),
    loadAccount(local),
    vault.exists(),
    vault.isUnlocked(),
    local.get<HealthRecord>("health"),
  ]);
  if (!account && !settings.senders.length) {
    app.replaceChildren(
      ...welcome(),
      h(
        "p",
        { class: "center" },
        h("button", { class: "link-btn", onclick: () => void chrome.runtime.openOptionsPage() }, "Advanced settings"),
      ),
    );
    return;
  }

  const children: Node[] = [
    h("h1", { class: "pop-title" }, "Send As"),
    h(
      "p",
      { class: "muted small" },
      `${account ? `${account.email} · ` : ""}${settings.senders.length} address${settings.senders.length === 1 ? "" : "es"} · ${!exists ? "no passphrase yet" : unlocked ? "unlocked" : "locked"}`,
    ),
    gmailStatus(health),
  ];
  if (message) children.push(h("p", { class: "error small", role: "alert" }, message));

  if (exists && !unlocked) {
    const input = h("input", {
      type: "password",
      placeholder: "Passphrase",
      autocomplete: "current-password",
      "aria-label": "Passphrase",
    });
    const submit = async () => {
      const result = (await chrome.runtime.sendMessage({ type: "unlock", passphrase: input.value })) as {
        ok: boolean;
        message?: string;
      };
      await render(result.ok ? "" : (result.message ?? "Couldn't unlock."));
    };
    input.addEventListener("keydown", (e) => e.key === "Enter" && void submit());
    children.push(
      h("div", { class: "row" }, input, h("button", { class: "primary", onclick: () => void submit() }, "Unlock")),
    );
  }
  children.push(
    h(
      "button",
      { class: "primary block", onclick: account ? openApp : () => void chrome.runtime.openOptionsPage() },
      account ? "Manage addresses" : "Open settings",
    ),
  );
  if (account)
    children.push(
      h("button", { class: "block", onclick: () => void chrome.runtime.openOptionsPage() }, "Advanced settings"),
    );
  if (unlocked)
    children.push(
      h(
        "button",
        {
          class: "link-btn",
          onclick: async () => {
            await chrome.runtime.sendMessage({ type: "lock" });
            await render();
          },
        },
        "Lock now",
      ),
    );
  app.replaceChildren(...children);
}

void render();
