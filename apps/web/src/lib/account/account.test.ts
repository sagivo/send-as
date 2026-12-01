import { describe, expect, test } from "bun:test";
import {
  createApi,
  formatCents,
  isFreeWebmail,
  isPastDue,
  isSubscribed,
  recordName,
  recordValue,
  type Me,
} from "./api";
import { stepOf, viewFor } from "./flow";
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
    pricePerAddressCents: 500,
    creditCents: 500,
    creditApplied: false,
    dueTodayCents: 0,
    ...billing,
  },
  ...over,
});
const addr = (email: string) => ({ email, name: "", status: "pending" as const });

describe("flow: sign in → addresses → activate → install", () => {
  test("each step follows cleanly from account state without a redundant count step", () => {
    const base = { signedIn: true, readyToActivate: false, awaitingPayment: false };
    expect(viewFor({ ...base, signedIn: false, me: null })).toBe("signin");
    // Signed in with no addresses goes straight to adding addresses.
    expect(viewFor({ ...base, me: me() })).toBe("setup");
    // Stays on setup while adding more addresses or reviewing DNS.
    expect(viewFor({ ...base, me: me({ addresses: [addr("a@b.co")] }) })).toBe("setup");
    // Moves to Activate when readyToActivate is set.
    expect(viewFor({ ...base, readyToActivate: true, me: me({ addresses: [addr("a@b.co")] }) })).toBe("pay");
    // Even if readyToActivate is true, removing the last address goes back to setup.
    expect(viewFor({ ...base, readyToActivate: true, me: me() })).toBe("setup");
    // Returning from Stripe shows confirming, then done once active.
    expect(viewFor({ ...base, awaitingPayment: true, me: me({ addresses: [addr("a@b.co")] }) })).toBe("confirming");
    expect(viewFor({ ...base, me: me({}, { status: "active", quantity: 1 }) })).toBe("done");
    // Past-due accounts route straight to billing attention even with 0 addresses.
    expect(viewFor({ ...base, me: me({}, { status: "past_due", quantity: 1 }) })).toBe("pay");
    expect(stepOf("signin")).toBe(1);
    expect(stepOf("setup")).toBe(2);
    expect(stepOf("pay")).toBe(3);
    expect(stepOf("confirming")).toBe(3);
    expect(stepOf("done")).toBe(4);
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
    expect(formatCents(0)).toBe("$0");
    expect(formatCents(500)).toBe("$5");
    expect(formatCents(550)).toBe("$5.50");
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
});
