import { createHandler } from "./background/handler";
import { chromeStore } from "./core/store";
import { Vault } from "./core/vault";
import type { Request } from "./core/types";

const local = chromeStore("local")!;
const vault = new Vault(local, chromeStore("session"));

const handle = createHandler({
  settings: local,
  vault,
  fetch: globalThis.fetch.bind(globalThis),
  openOptions: () => chrome.runtime.openOptionsPage(),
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

// First run: open the welcome flow (sign in → addresses → payment → set up) so setup starts right away.
chrome.runtime.onInstalled.addListener((details) => {
  if (details.reason === "install") void chrome.tabs.create({ url: chrome.runtime.getURL("app.html") });
});
