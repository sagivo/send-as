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

chrome.runtime.onMessage.addListener((message: Request, sender, sendResponse) => {
  handle(message, { fromContentScript: !!sender.tab }).then(sendResponse, () =>
    sendResponse({ ok: false, message: "Something went wrong." }),
  );
  return true; // keep the channel open for the async response
});

// First run: open settings so setup starts right away.
chrome.runtime.onInstalled.addListener((details) => {
  if (details.reason === "install") void chrome.runtime.openOptionsPage();
});
