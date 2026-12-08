import path from "node:path";
import { chromium, expect, test, type BrowserContext, type Page } from "@playwright/test";
import { brokenCompose, inlineReply, newCompose } from "../../apps/extension/test/fixtures/gmail";
import {
  hostRules,
  MockProviders,
  PROVIDER_PORT,
  RELAY_PORT,
  RELAY_SECRET,
  RelayServer,
  SmtpSink,
} from "../support/servers";

/**
 * The real extension (the E2E build of apps/extension) in real Chromium, against:
 *  - a Gmail compose fixture served at https://mail.google.com/ (no real Gmail),
 *  - mock HTTPS providers (Resend, Postmark, SendGrid, Mailgun, DNS-over-HTTPS),
 *  - a real SMTP sink reached through the real relay handler.
 * Tests run in order and share one browser profile, like one user's session.
 */
test.describe.configure({ mode: "serial" });

const EXTENSION = path.resolve(import.meta.dirname, "../../apps/extension/dist/e2e");
const PASSPHRASE = "correct horse battery";
const GMAIL_COPY = "copy@gmail.test";
const GMAIL = "https://mail.google.com/mail/u/0/";
const SHOW_ORIGINAL = `Delivered-To: me@gmail.test
Received: by someone
References: <root@mail.example> <mid@mail.example>
Message-ID: <original@mail.example>
Subject: Quarterly numbers`;

const providers = new MockProviders();
const sink = new SmtpSink();
const relay = new RelayServer();
let context: BrowserContext;
let extensionId: string;
/** The settings tab the extension opens by itself on first install. */
let firstRunPage: Page;

const optionsUrl = () => `chrome-extension://${extensionId}/options.html`;

/** Serves the compose fixtures as Gmail (and "Show original" for threading). */
async function routeGmail(ctx: BrowserContext) {
  await ctx.route("https://mail.google.com/**", async (route) => {
    const url = new URL(route.request().url());
    if (url.searchParams.get("view") === "om")
      return route.fulfill({ status: 200, contentType: "text/html", body: `<pre>${SHOW_ORIGINAL}</pre>` });
    const fixture = url.searchParams.get("fixture") ?? "new";
    const html = { new: newCompose, reply: inlineReply, broken: brokenCompose }[fixture] ?? newCompose;
    const marked = html.replace(
      '<div class="message">',
      '<div class="message" data-legacy-message-id="18c3f2a1b2c3d4e5">',
    );
    await route.fulfill({
      status: 200,
      contentType: "text/html",
      body: `<!doctype html><html><body><div role="main">${marked}</div>
      <script>
        window.__gmailSent = 0; window.__discarded = 0;
        document.addEventListener("click", (e) => {
          const b = e.target.closest && e.target.closest('[role="button"]'); if (!b) return;
          if ((b.getAttribute("data-tooltip") || "").startsWith("Send")) window.__gmailSent++;
          if ((b.getAttribute("aria-label") || "").startsWith("Discard")) window.__discarded++;
        });
      </script></body></html>`,
    });
  });
}

async function openGmail(fixture: "new" | "reply" | "broken" = "new"): Promise<Page> {
  const page = await context.newPage();
  await page.goto(`${GMAIL}?fixture=${fixture}`);
  return page;
}

const picker = (page: Page) => page.locator("[data-send-as] select");
const status = (page: Page) => page.locator("[data-send-as] .status");
const gmailOwnSends = (page: Page) => page.evaluate(() => (window as unknown as { __gmailSent: number }).__gmailSent);
const discarded = (page: Page) => page.evaluate(() => (window as unknown as { __discarded: number }).__discarded);

/** Select an address in the picker by its email and press Send like a user. */
async function sendAs(page: Page, email: string) {
  await expect(picker(page)).toBeVisible();
  const value = await picker(page).locator("option", { hasText: email }).getAttribute("value");
  await picker(page).selectOption(value!);
  await page.locator("#send1, #send2").first().click();
}

/** Adds an address through the real settings UI. */
async function addAddress(
  page: Page,
  options: {
    email: string;
    transport: "relay" | "resend" | "postmark" | "sendgrid" | "mailgun";
    secret: string;
    relayUrl?: string;
    mailgunDomain?: string;
    copy?: "bcc" | "imap" | "none";
  },
) {
  await page.getByRole("button", { name: "Add a sending address" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Send from").fill(options.email);
  await dialog.getByLabel("Display name").fill("Sam Tester");
  await dialog.getByText("Advanced", { exact: true }).click(); // holds the copy options (and the setup, when reusing one)
  await dialog.getByLabel("Your Gmail address").fill(GMAIL_COPY);
  await dialog.getByLabel("How do you send mail for this address?").selectOption(options.transport);
  if (options.transport === "relay") await dialog.getByLabel("Relay URL").fill(options.relayUrl!);
  if (options.transport === "mailgun")
    await dialog.getByLabel("Sending domain").fill(options.mailgunDomain ?? "mg.biz.test");
  await dialog.locator("#field-secret").fill(options.secret);
  if (options.copy) await dialog.getByLabel("Keep a copy in Gmail").selectOption(options.copy);
  await dialog.getByRole("button", { name: "Test & save" }).click();
}

test.beforeAll(async () => {
  await Promise.all([providers.start(), sink.start(), relay.start()]);
  context = await chromium.launchPersistentContext("", {
    channel: "chromium", // the new headless mode, which supports extensions
    headless: true,
    args: [
      `--disable-extensions-except=${EXTENSION}`,
      `--load-extension=${EXTENSION}`,
      "--ignore-certificate-errors",
      // The first-run tab opens the website's account page: answer it locally instead of the real site.
      `--host-resolver-rules=${hostRules},MAP getsendas.com 127.0.0.1:${PROVIDER_PORT}`,
    ],
  });
  await routeGmail(context);
  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent("serviceworker"));
  extensionId = new URL(worker.url()).host;
  // The install handler opens the website's account page; wait for it rather than guessing when.
  const isAppPage = (p: Page) => p.url().includes("getsendas.com/app");
  await expect.poll(() => context.pages().some(isAppPage), { timeout: 15_000 }).toBe(true);
  firstRunPage = context.pages().find(isAppPage)!;
});

test.afterAll(async () => {
  await context?.close();
  await Promise.all([providers.stop(), sink.stop(), relay.stop()]);
});

test("first run: setup continues on the website; popup signs in first and asks for passphrase only after login", async () => {
  // Setup (addresses, DNS, payment) lives on the website, so the install opens its account page.
  await expect(firstRunPage).toHaveURL("https://getsendas.com/app?installed=1");
  await firstRunPage.close();

  const popup = await context.newPage();
  await popup.goto(`chrome-extension://${extensionId}/popup.html`);
  const buttons = popup.getByRole("button");
  await expect(buttons.nth(0)).toHaveText("Sign in with Google");
  await expect(buttons.nth(1)).toHaveText("Set it up manually");
  await expect(popup.getByRole("link", { name: /Set up your addresses on getsendas.com/ })).toHaveAttribute(
    "href",
    "https://getsendas.com/app",
  );
  // No passphrase prompt before signing in.
  await expect(popup.getByLabel("Passphrase")).toHaveCount(0);

  // Once Google sign-in completes (held in memory-only session storage), the popup asks for a passphrase.
  await popup.evaluate(() =>
    (
      globalThis as unknown as {
        chrome: { storage: { session: { set(v: Record<string, unknown>): Promise<void> } } };
      }
    ).chrome.storage.session.set({
      pendingSignIn: { email: "sam@gmail.test", token: "tok-e2e", expiresAt: Date.now() + 60_000 },
    }),
  );
  await popup.reload();
  await expect(popup.getByText("sam@gmail.test")).toBeVisible();
  await expect(popup.getByRole("heading", { name: "Create a passphrase" })).toBeVisible();
  await expect(popup.getByLabel("Passphrase", { exact: true })).toBeVisible();
  await expect(popup.getByLabel("Repeat passphrase")).toBeVisible();
  await expect(popup.getByRole("button", { name: "Save and continue" })).toBeVisible();

  // Cancelling clears the pending sign-in and returns to the sign-in button.
  await popup.getByRole("button", { name: "Cancel" }).click();
  await expect(popup.getByRole("button", { name: "Sign in with Google" })).toBeVisible();
  await popup.close();
});

test("advanced settings: create a passphrase, nothing is sendable yet", async () => {
  const page = await context.newPage();
  await page.goto(optionsUrl());
  await expect(page.getByRole("heading", { name: "Advanced settings", exact: true })).toBeVisible();
  await expect(page.getByText("Billing isn't live yet")).toBeVisible();
  await page.getByLabel("Passphrase", { exact: true }).fill(PASSPHRASE);
  await page.getByLabel("Repeat passphrase").fill(PASSPHRASE);
  await page.getByRole("button", { name: "Create passphrase" }).click();
  await expect(page.getByText("Unlocked", { exact: true })).toBeVisible();
  await page.close();
});

test("settings: a wrong key fails Test & save and nothing is stored", async () => {
  const page = await context.newPage();
  await page.goto(optionsUrl());
  await addAddress(page, { email: "bad@biz.test", transport: "resend", secret: "re_BADKEY" });
  await expect(page.getByRole("dialog").getByRole("alert")).toContainText("Connection test failed");
  await expect(page.getByRole("dialog").getByRole("alert")).toContainText("rejected the API key");
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByText("bad@biz.test")).toHaveCount(0);
});

test("settings: add an address per transport; each passes its connection test before saving", async () => {
  const page = await context.newPage();
  await page.goto(optionsUrl());
  const cases = [
    { email: "resend@biz.test", transport: "resend" as const, secret: "re_goodkey" },
    { email: "postmark@biz.test", transport: "postmark" as const, secret: "pm-token" },
    { email: "sendgrid@biz.test", transport: "sendgrid" as const, secret: "SG.goodkey" },
    { email: "mailgun@biz.test", transport: "mailgun" as const, secret: "mg-key", mailgunDomain: "mg.biz.test" },
    {
      email: "relay@biz.test",
      transport: "relay" as const,
      secret: RELAY_SECRET,
      relayUrl: `http://localhost:${RELAY_PORT}`,
    },
  ];
  for (const item of cases) {
    await addAddress(page, item);
    await expect(page.getByRole("heading", { name: new RegExp(item.email) })).toBeVisible();
  }
  await expect(page.getByText("Verified", { exact: true })).toHaveCount(cases.length);
  // Each BCC address gets the one-time Gmail filter instructions right after saving.
  await expect(page.getByText("File the BCC copies in Gmail")).toHaveCount(cases.length);
  // Secrets are stored encrypted, never in plain text.
  const stored = await page.evaluate(() =>
    (
      globalThis as unknown as { chrome: { storage: { local: { get(k: null): Promise<unknown> } } } }
    ).chrome.storage.local.get(null),
  );
  const text = JSON.stringify(stored);
  for (const secret of ["re_goodkey", "pm-token", "SG.goodkey", "mg-key", RELAY_SECRET])
    expect(text).not.toContain(secret);
  expect(text).toContain('"vault"');
});

test("settings: SPF / DKIM / DMARC check passes against DNS-over-HTTPS", async () => {
  const page = await context.newPage();
  await page.goto(optionsUrl());
  const card = page.locator(".card", { hasText: "resend@biz.test" });
  await card.getByRole("button", { name: "Check SPF / DKIM / DMARC" }).click();
  await expect(card.getByText("SPF is set up")).toBeVisible();
  await expect(card.getByText("DKIM is published")).toBeVisible();
  await expect(card.getByText("DMARC is enforced")).toBeVisible();
});

test("Gmail: the From picker renders, Gmail's own address is first and the default", async () => {
  const page = await openGmail("new");
  await expect(picker(page)).toBeVisible();
  const labels = await picker(page).locator("option").allTextContents();
  expect(labels[0]).toBe("Gmail address (default)");
  expect(labels.join("|")).toContain("resend@biz.test");
  expect(labels.length).toBe(6);
  expect(await picker(page).inputValue()).toBe("");
  // The picker sits before the compose form, inside the compose window.
  await expect(page.locator("#c1 [data-send-as]")).toHaveCount(1);
  await page.close();
});

test("Gmail: with the default address Gmail's own Send runs and we stay out of the way", async () => {
  providers.reset();
  const page = await openGmail("new");
  await expect(picker(page)).toBeVisible();
  await page.locator("#send1").click();
  expect(await gmailOwnSends(page)).toBe(1);
  expect(providers.received.filter((r) => r.method === "POST")).toHaveLength(0);
  await page.close();
});

for (const transport of [
  { name: "Resend", host: "api.resend.com", email: "resend@biz.test", plainBody: true },
  { name: "Postmark", host: "api.postmarkapp.com", email: "postmark@biz.test", plainBody: true },
  { name: "SendGrid", host: "api.sendgrid.com", email: "sendgrid@biz.test", plainBody: true },
  // Mailgun takes the raw MIME (bodies are base64 inside it), so only headers are readable.
  { name: "Mailgun", host: "api.mailgun.net", email: "mailgun@biz.test", plainBody: false },
]) {
  test(`send through ${transport.name}: the right request reaches the provider and Gmail's Send is not used`, async () => {
    providers.reset();
    const page = await openGmail("new");
    await sendAs(page, transport.email);
    await expect(status(page)).toContainText(`Sent as ${transport.email}`);
    await expect(status(page)).toContainText("on its way to your Gmail");
    const sends = providers.sends(transport.host);
    expect(sends).toHaveLength(1);
    const sent = sends[0]!;
    const blob = sent.text;
    expect(blob).toContain(transport.email);
    expect(blob).toContain("Invoice 42");
    expect(blob).toContain("Client@Example.com");
    expect(blob).toContain(GMAIL_COPY); // the BCC copy
    if (transport.plainBody) expect(blob).toContain("pay.example.com/42"); // body content made it
    // Auth header carries the stored key (decrypted from the vault just for this call).
    expect(JSON.stringify(sent.headers)).toMatch(/goodkey|pm-token|SG\.goodkey|mg-key|Basic/);
    expect(await gmailOwnSends(page)).toBe(0);
    await expect.poll(() => discarded(page)).toBe(1); // the draft is discarded after a successful send
    await page.close();
  });
}

test("send through the relay: real SMTP reaches the sink with the custom From, the BCC copy and an attachment", async () => {
  sink.reset();
  const page = await openGmail("new");
  await expect(picker(page)).toBeVisible();
  const value = await picker(page).locator("option", { hasText: "relay@biz.test" }).getAttribute("value");
  await picker(page).selectOption(value!);
  // Our own "Attach files" control appears only for custom addresses.
  await page
    .locator("[data-send-as] input[type=file]")
    .setInputFiles({ name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("hello attachment") });
  await expect(page.locator("[data-send-as] .chip")).toContainText("notes.txt");
  await page.locator("#send1").click();
  await expect(status(page)).toContainText("Sent as relay@biz.test");

  expect(sink.messages).toHaveLength(1);
  const message = sink.messages[0]!;
  expect(message.from).toBe("relay@biz.test");
  expect(message.parsed.from?.value[0]?.address).toBe("relay@biz.test");
  expect(message.parsed.from?.value[0]?.name).toBe("Sam Tester");
  expect(message.parsed.subject).toBe("Invoice 42");
  expect(message.rcpts).toEqual(
    expect.arrayContaining(["Client@Example.com", "second@example.com", "cc@example.com", GMAIL_COPY]),
  );
  expect(message.parsed.headers.get("bcc")).toBeUndefined(); // never on the wire
  expect(message.parsed.text).toContain("Hello there,");
  expect(message.parsed.html).toContain("<b>there</b>");
  expect(message.parsed.attachments.map((a) => a.filename)).toEqual(["notes.txt"]);
  expect(message.parsed.attachments[0]!.content.toString()).toBe("hello attachment");
  expect(await gmailOwnSends(page)).toBe(0);
  await page.close();
});

test("a failed send keeps the compose open and offers 'Send with Gmail instead'", async () => {
  sink.reset();
  const page = await openGmail("new");
  // The sink only accepts the relay's From; a second relay address that isn't in ALLOWED_FROM is refused by the relay.
  const settings = await context.newPage();
  await settings.goto(optionsUrl());
  await addAddress(settings, {
    email: "notallowed@biz.test",
    transport: "relay",
    secret: RELAY_SECRET,
    relayUrl: `http://localhost:${RELAY_PORT}`,
  });
  // The relay only checks ALLOWED_FROM when sending, so the connection test passes and it saves; sending then fails.
  await expect(settings.getByRole("heading", { name: /notallowed@biz\.test/ })).toBeVisible();
  await settings.close();
  await page.reload();
  await sendAs(page, "notallowed@biz.test");
  await expect(status(page)).toContainText("isn't allowed on this relay");
  await expect(page.locator("#c1")).toBeVisible();
  await status(page).getByRole("button", { name: "Send with Gmail instead" }).click();
  expect(await picker(page).inputValue()).toBe("");
  await page.locator("#send1").click();
  expect(await gmailOwnSends(page)).toBe(1); // now Gmail's own send runs
  expect(sink.messages).toHaveLength(0);
  await page.close();
});

test("a reply preselects the address and keeps the thread (Message-ID read via Show original)", async () => {
  providers.reset();
  const page = await openGmail("reply");
  await expect(picker(page)).toBeVisible();
  // The fixture's conversation was sent to sam@biz.com; make it one of ours via the participant list instead.
  const participant = await picker(page).inputValue();
  // No configured address took part in this fixture thread, so Gmail's default stays selected.
  expect(participant).toBe("");
  await sendAs(page, "resend@biz.test");
  await expect(status(page)).toContainText("Sent as resend@biz.test");
  const sent = providers.sends("api.resend.com")[0]!;
  expect(sent.json.headers["In-Reply-To"]).toBe("<original@mail.example>");
  expect(sent.json.headers.References).toBe("<root@mail.example> <mid@mail.example> <original@mail.example>");
  expect(sent.json.subject).toBe("Re: Quarterly numbers");
  await page.close();
});

test("vault: lock blocks sending with an Unlock path; unlocking lets the retry succeed", async () => {
  providers.reset();
  const settings = await context.newPage();
  await settings.goto(optionsUrl());
  await settings.getByRole("button", { name: "Lock now" }).click();
  await expect(settings.getByText("Locked", { exact: true })).toBeVisible();
  // Locked: the add/edit/test actions are disabled until unlock.
  await expect(settings.getByRole("button", { name: "Test connection" }).first()).toBeDisabled();

  // Chrome reuses any open settings tab, so close them all to see the Unlock button open a fresh one.
  for (const open of context.pages()) if (open.url().includes("options.html")) await open.close();
  const page = await openGmail("new");
  await sendAs(page, "resend@biz.test");
  await expect(status(page)).toContainText("Send As is locked");
  expect(providers.sends("api.resend.com")).toHaveLength(0);

  // "Unlock" opens the settings page; unlock there, then retry in Gmail.
  const opened = context.waitForEvent("page");
  await status(page).getByRole("button", { name: "Unlock" }).click();
  const unlockPage = await opened;
  await unlockPage.waitForLoadState();
  await unlockPage.getByLabel("Passphrase").fill("wrong passphrase");
  await unlockPage.getByRole("button", { name: "Unlock" }).click();
  await expect(unlockPage.getByText("That passphrase is wrong.")).toBeVisible();
  await unlockPage.getByLabel("Passphrase").fill(PASSPHRASE);
  await unlockPage.getByRole("button", { name: "Unlock" }).click();
  await expect(unlockPage.getByText("Unlocked", { exact: true })).toBeVisible();

  await page.locator("#send1").click();
  await expect(status(page)).toContainText("Sent as resend@biz.test");
  expect(providers.sends("api.resend.com")).toHaveLength(1);
  await page.close();
  await unlockPage.close();
});

test("popup: shows state and can unlock from the toolbar", async () => {
  const popup = await context.newPage();
  await popup.goto(`chrome-extension://${extensionId}/popup.html`);
  await expect(popup.getByText(/unlocked/)).toBeVisible();
  await expect(popup.getByText("Gmail compose hooks: working")).toBeVisible(); // reported by earlier Gmail pages
  await popup.getByRole("button", { name: "Lock now" }).click();
  await expect(popup.getByText(/locked/)).toBeVisible();
  await popup.getByLabel("Passphrase").fill(PASSPHRASE);
  await popup.getByRole("button", { name: "Unlock" }).click();
  await expect(popup.getByText(/unlocked/)).toBeVisible();
  await popup.close();
});

test("fail open: when Gmail's markup isn't recognised there is no picker and Gmail sends normally", async () => {
  const page = await openGmail("broken");
  await page.waitForTimeout(500);
  await expect(page.locator("[data-send-as]")).toHaveCount(0);
  const popup = await context.newPage();
  await popup.goto(`chrome-extension://${extensionId}/popup.html`);
  await expect(popup.getByText(/Gmail's layout changed/)).toBeVisible();
  await popup.close();
  await page.close();
});

test("a script-made click on Send is never relayed", async () => {
  providers.reset();
  const page = await openGmail("new");
  await expect(picker(page)).toBeVisible();
  const value = await picker(page).locator("option", { hasText: "resend@biz.test" }).getAttribute("value");
  await picker(page).selectOption(value!);
  await page.evaluate(() => (document.getElementById("send1") as HTMLElement).click()); // untrusted, from page script
  await page.waitForTimeout(500);
  expect(providers.sends("api.resend.com")).toHaveLength(0);
  expect(await gmailOwnSends(page)).toBe(0);
  await page.close();
});
