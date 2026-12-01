import { chromeStore } from "./core/store";
import { loadSettings } from "./core/settings";
import type { HealthRecord } from "./core/types";
import { Vault } from "./core/vault";
import { $, h } from "./ui/dom";

const local = chromeStore("local")!;
const vault = new Vault(local, chromeStore("session"));
const app = $("#app");

async function render(message = "") {
  const [settings, exists, unlocked, health] = await Promise.all([
    loadSettings(local),
    vault.exists(),
    vault.isUnlocked(),
    local.get<HealthRecord>("health"),
  ]);
  const gmail = !health
    ? h("p", { class: "muted small" }, "Open Gmail and start a message to check the connection.")
    : health.ok
      ? h("p", { class: "pass small" }, "Gmail compose hooks: working")
      : h(
          "p",
          { class: "fail small" },
          `Gmail's layout changed (couldn't find: ${health.missing.join(", ")}). Gmail's own Send still works. Check for an update.`,
        );

  const children: Node[] = [
    h("h1", { style: "font-size:16px" }, "SendAs Bridge"),
    h(
      "p",
      { class: "muted small" },
      `${settings.senders.length} address${settings.senders.length === 1 ? "" : "es"} · ${!exists ? "no passphrase yet" : unlocked ? "unlocked" : "locked"}`,
    ),
    gmail,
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
  } else if (unlocked) {
    children.push(
      h(
        "button",
        {
          onclick: async () => {
            await chrome.runtime.sendMessage({ type: "lock" });
            await render();
          },
        },
        "Lock now",
      ),
    );
  }
  children.push(
    h(
      "p",
      {},
      h(
        "button",
        { class: exists ? "" : "primary", onclick: () => void chrome.runtime.openOptionsPage() },
        "Open settings",
      ),
    ),
  );
  app.replaceChildren(...children);
}

void render();
