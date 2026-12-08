import { createHandler } from "./background/handler";
import { signInWithGoogle } from "./core/hosted-auth";
import { APP_URL } from "./core/presets";
import { chromeStore } from "./core/store";
import { Vault } from "./core/vault";
import type { Request } from "./core/types";

const local = chromeStore("local")!;
const session = chromeStore("session");
const vault = new Vault(local, session);

const handle = createHandler({
  settings: local,
  session,
  vault,
  fetch: globalThis.fetch.bind(globalThis),
  openOptions: () => chrome.runtime.openOptionsPage(),
  signIn: signInWithGoogle,
  openApp: async () => void (await chrome.tabs.create({ url: APP_URL })),
  onPendingChange: async (pending) => {
    try {
      await chrome.action?.setBadgeBackgroundColor?.({ color: "#1a65d6" });
      await chrome.action?.setBadgeText?.({ text: pending ? "•" : "" });
      if (pending) await chrome.action?.openPopup?.();
    } catch {
      // Badge or auto-open may be unavailable in some browser states; clicking the icon still opens the passphrase step.
    }
  },
});

/**
 * Only the extension's own pages (popup, settings) may unlock or lock the vault. Content scripts run
 * in web pages, so their sender URL is that page's address; the browser sets it, a page can't forge it.
 */
const isExtensionPage = (sender: chrome.runtime.MessageSender) => !!sender.url?.startsWith(chrome.runtime.getURL(""));

chrome.runtime.onMessage.addListener((message: Request, sender, sendResponse) => {
  handle(message, { fromContentScript: !isExtensionPage(sender) }).then(sendResponse, () =>
    sendResponse({ ok: false, message: "Something went wrong." }),
  );
  return true; // keep the channel open for the async response
});

// First run: the website is where setup happens (and usually where the user came from). Its account page loads
// no analytics, so opening it records nothing about the install.
chrome.runtime.onInstalled.addListener((details) => {
  if (details.reason === "install") void chrome.tabs.create({ url: `${APP_URL}?installed=1` });
});
