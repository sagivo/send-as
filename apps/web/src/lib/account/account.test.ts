import { describe, expect, test } from "bun:test";
import {
  cardLabel,
  createApi,
  formatCents,
  formatDate,
  isFreeWebmail,
  isPastDue,
  isSubscribed,
  recordName,
  recordValue,
  sortDnsRecords,
  type Me,
} from "./api";
import { stepOf, viewFor, type View } from "./flow";
import { googleAuthUrl, readRedirect } from "./google";

const me = (over: Partial<Me> = {}, billing: Partial<Me["billing"]> = {}): Me => ({
  email: "me@gmail.com",
  domains: [],
  addresses: [],
  billing: {
    enforced: true,
    status: "none",
    quantity: 0,
    addresses: 0,
    pricePerAddressCents: 1000,
    creditCents: 0,
    creditApplied: false,
    dueTodayCents: 0,
    ...billing,
  },
  ...over,
});
const addr = (email: string) => ({ email, name: "", status: "pending" as const });

describe("flow: sign in → addresses → payment → DNS → install → dashboard", () => {
  test("each step follows cleanly from account state", () => {
    const base = { signedIn: true, readyToActivate: false, awaitingPayment: false };
    const paid = { status: "active", quantity: 1 };
    expect(viewFor({ ...base, signedIn: false, me: null })).toBe("signin");
    // Signed in with no addresses goes straight to choosing addresses.
    expect(viewFor({ ...base, me: me() })).toBe("setup");
    // Stays on setup while adding or removing addresses.
    expect(viewFor({ ...base, me: me({ addresses: [addr("a@b.co")] }) })).toBe("setup");
    // Moves to payment when readyToActivate is set.
    expect(viewFor({ ...base, readyToActivate: true, me: me({ addresses: [addr("a@b.co")] }) })).toBe("pay");
    // Even if readyToActivate is true, removing the last address goes back to setup.
    expect(viewFor({ ...base, readyToActivate: true, me: me() })).toBe("setup");
    // Returning from Stripe shows confirming.
    expect(viewFor({ ...base, awaitingPayment: true, me: me({ addresses: [addr("a@b.co")] }) })).toBe("confirming");
    // Just paid: DNS comes only now, unless the user chose to finish it later, then install.
    const onboarding = { ...base, onboarding: true };
    expect(viewFor({ ...onboarding, me: me({ addresses: [addr("a@b.co")] }, paid) })).toBe("dns");
    expect(viewFor({ ...onboarding, dnsLater: true, me: me({ addresses: [addr("a@b.co")] }, paid) })).toBe("done");
    const verified = { ...addr("a@b.co"), status: "verified" as const };
    expect(viewFor({ ...onboarding, me: me({ addresses: [verified] }, paid) })).toBe("done");
    // Every later visit by a paying account opens the dashboard, pending DNS or not.
    expect(viewFor({ ...base, me: me({ addresses: [addr("a@b.co")] }, paid) })).toBe("dashboard");
    expect(viewFor({ ...base, me: me({ addresses: [verified] }, paid) })).toBe("dashboard");
    // Past-due accounts land on the dashboard, which says what to fix, even with 0 addresses.
    expect(viewFor({ ...base, me: me({}, { status: "past_due", quantity: 1 }) })).toBe("dashboard");
    // A cancelled plan starts over at payment.
    const cancelled = me({ addresses: [verified] }, { status: "canceled", quantity: 1 });
    expect(viewFor({ ...base, readyToActivate: true, me: cancelled })).toBe("pay");
    expect(["signin", "setup", "pay", "confirming", "dns", "done", "dashboard"].map((v) => stepOf(v as View))).toEqual([
      1,
      2,
      3,
      3,
      4,
      5,
      null,
    ]);
  });

  test("subscription and billing helpers classify statuses and domains accurately", () => {
    expect(isSubscribed(me({}, { status: "past_due", quantity: 2 }))).toBe(false);
    expect(isPastDue(me({}, { status: "past_due", quantity: 2 }))).toBe(true);
    expect(isSubscribed(me({}, { status: "trialing", quantity: 2 }))).toBe(true);
    expect(isFreeWebmail("you@gmail.com")).toBe(true);
    expect(isFreeWebmail("you@outlook.com")).toBe(true);
    expect(isFreeWebmail("you@yourbiz.com")).toBe(false);
    expect(recordName({ name: "" })).toBe("@");
    expect(recordName({ name: "resend._domainkey" })).toBe("resend._domainkey");
    const raw = [
      { type: "TXT", name: "send", value: "v=spf1" },
      { type: "MX", name: "send", value: "mx.example", priority: 10 },
      { type: "txt", name: "resend._domainkey", value: "p=abc" },
      { type: "CNAME", name: "rsend", value: "send.example" },
    ];
    expect(sortDnsRecords(raw).map((r) => `${r.type?.toUpperCase()} ${r.name}`)).toEqual([
      "CNAME rsend",
      "MX send",
      "TXT resend._domainkey",
      "TXT send",
    ]);
    expect(raw[0]!.type).toBe("TXT");
    expect(formatCents(0)).toBe("$0");
    expect(formatCents(500)).toBe("$5");
    expect(formatCents(550)).toBe("$5.50");
    expect(formatDate(Date.UTC(2027, 0, 5, 12))).toBe("Jan 5, 2027");
    expect(cardLabel({ brand: "visa", last4: "4242" })).toBe("Visa •••• 4242");
    expect(cardLabel({ brand: "amex", last4: "0005" })).toBe("Amex •••• 0005");
  });
});

describe("Google sign-in", () => {
  test("asks for identity only and checks the state on return", () => {
    const url = new URL(
      googleAuthUrl({ clientId: "c", redirectUri: "https://getsendas.com/app", nonce: "n", state: "s" }),
    );
    expect(url.searchParams.get("scope")).toBe("openid email");
    expect(url.searchParams.get("response_type")).toBe("id_token");
    expect(readRedirect("", "s")).toBeNull();
    expect(readRedirect("#id_token=abc&state=s", "s")).toEqual({ idToken: "abc" });
    expect(readRedirect("#id_token=abc&state=other", "s")).toHaveProperty("error");
    expect(readRedirect("#error=access_denied&state=s", "s")).toEqual({ error: "Sign-in was cancelled." });
  });
});

describe("api client", () => {
  test("sends the bearer token, never cookies, confirms checkout, and surfaces relay messages", async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const fetchFn = (async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      if (url.endsWith("/v1/addresses"))
        return Response.json({ ok: false, message: "Enter an address" }, { status: 400 });
      if (url.endsWith("/v1/me")) return new Response("{}", { status: 401 });
      if (url.endsWith("/v1/billing/confirm")) return Response.json({ ok: true, status: "active", quantity: 2 });
      return Response.json({ ok: true, url: "https://checkout" });
    }) as unknown as typeof fetch;
    const api = createApi("https://relay.test/ignored", () => "tok", fetchFn);
    expect((await api.checkout()).url).toBe("https://checkout");
    expect(calls[0]!.url).toBe("https://relay.test/v1/billing/checkout");
    expect((calls[0]!.init.headers as Record<string, string>).authorization).toBe("Bearer tok");
    expect(calls[0]!.init.credentials).toBe("omit");
    expect(await api.confirmCheckout("cs_test_1")).toEqual({ ok: true, status: "active", quantity: 2 });
    await expect(api.addAddress("x", "")).rejects.toThrow("Enter an address");
    await expect(api.me()).rejects.toMatchObject({ status: 401 });
    await api.signIn("id", "n");
    expect((calls.at(-1)!.init.headers as Record<string, string>).authorization).toBeUndefined();
    expect(recordValue({ type: "MX", value: "mx.example", priority: 10 })).toBe("10 mx.example");
  });
  test("buying and removing addresses on an active plan use the billing endpoints", async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const fetchFn = (async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      if (url.endsWith("/address-preview"))
        return Response.json({ ok: true, quantity: 3, monthlyCents: 3000, dueTodayCents: 450 });
      if (url.endsWith("/v1/billing/address"))
        return Response.json({
          ok: true,
          address: { email: "a@b.co", name: "", status: "pending" },
          domain: null,
          quantity: 3,
        });
      return Response.json({ ok: true });
    }) as unknown as typeof fetch;
    const api = createApi("https://relay.test", () => "tok", fetchFn);
    expect(await api.previewAddress()).toMatchObject({ quantity: 3, dueTodayCents: 450 });
    expect((await api.buyAddress("a@b.co", "A")).quantity).toBe(3);
    expect(calls[1]!.init.body).toBe(JSON.stringify({ email: "a@b.co", name: "A" }));
    await api.removeAddress("a@b.co");
    expect(calls[2]!.url).toBe("https://relay.test/v1/addresses/a%40b.co");
    expect(calls[2]!.init.method).toBe("DELETE");
    await api.restoreAddress("a@b.co");
    expect(calls[3]!.url).toBe("https://relay.test/v1/addresses/a%40b.co/restore");
    expect(calls[3]!.init.method).toBe("POST");
    await api.billingSummary();
    expect(calls[4]!.url).toBe("https://relay.test/v1/billing/summary");
    expect(calls[4]!.init.method).toBeUndefined();
  });
  test("one-click DNS posts the zone and treats 404 as unavailable", async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const fetchFn = (async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      return url.includes("/biz.com/")
        ? Response.json({ ok: true, provider: "Cloudflare", url: "https://dash.cloudflare.com/domainconnect/x" })
        : Response.json({ ok: false, message: "nope" }, { status: 404 });
    }) as unknown as typeof fetch;
    const api = createApi("https://relay.test", () => "tok", fetchFn);
    expect(await api.connectDomain("biz.com", "biz.com")).toMatchObject({ provider: "Cloudflare" });
    expect(calls[0]!.url).toBe("https://relay.test/v1/domains/biz.com/connect");
    expect(calls[0]!.init.body).toBe(JSON.stringify({ zone: "biz.com", supportsManualCname: true }));
    await expect(api.connectDomain("other.com", "other.com")).rejects.toMatchObject({ status: 404 });
  });
});
