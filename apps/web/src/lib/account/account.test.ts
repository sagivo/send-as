import { describe, expect, test } from "bun:test";
import { createApi, isSubscribed, recordValue, type Me } from "./api";
import { clampTarget, stepOf, viewFor } from "./flow";
import { googleAuthUrl, readRedirect } from "./google";

const me = (over: Partial<Me> = {}, billing: Partial<Me["billing"]> = {}): Me => ({
  email: "me@gmail.com",
  domains: [],
  addresses: [],
  billing: { enforced: true, status: "none", quantity: 0, addresses: 0, ...billing },
  ...over,
});
const addr = (email: string) => ({ email, name: "", status: "pending" as const });

describe("flow: sign in → how many → set up → pay → install", () => {
  test("each step follows from the account state", () => {
    const base = { signedIn: true, target: null, awaitingPayment: false };
    expect(viewFor({ ...base, signedIn: false, me: null })).toBe("signin");
    expect(viewFor({ ...base, me: me() })).toBe("count");
    expect(viewFor({ ...base, target: 2, me: me({ addresses: [addr("a@b.co")] }) })).toBe("setup");
    expect(viewFor({ ...base, target: 2, me: me({ addresses: [addr("a@b.co"), addr("c@b.co")] }) })).toBe("pay");
    // Came back without a remembered target: pay for what's set up.
    expect(viewFor({ ...base, me: me({ addresses: [addr("a@b.co")] }) })).toBe("pay");
    expect(viewFor({ ...base, awaitingPayment: true, me: me({ addresses: [addr("a@b.co")] }) })).toBe("confirming");
    expect(viewFor({ ...base, me: me({}, { status: "active", quantity: 1 }) })).toBe("done");
    expect(stepOf("done")).toBe(5);
    expect(clampTarget(0)).toBe(1);
    expect(clampTarget(999)).toBe(50);
  });
  test("a past-due or cancelled plan isn't treated as paid", () => {
    expect(isSubscribed(me({}, { status: "past_due", quantity: 2 }))).toBe(false);
    expect(isSubscribed(me({}, { status: "trialing", quantity: 2 }))).toBe(true);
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
  test("sends the bearer token, never cookies, and surfaces the relay's message", async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const fetchFn = (async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      if (url.endsWith("/v1/addresses"))
        return Response.json({ ok: false, message: "Enter an address" }, { status: 400 });
      if (url.endsWith("/v1/me")) return new Response("{}", { status: 401 });
      return Response.json({ ok: true, url: "https://checkout" });
    }) as unknown as typeof fetch;
    const api = createApi("https://relay.test/ignored", () => "tok", fetchFn);
    expect((await api.checkout()).url).toBe("https://checkout");
    expect(calls[0]!.url).toBe("https://relay.test/v1/billing/checkout");
    expect((calls[0]!.init.headers as Record<string, string>).authorization).toBe("Bearer tok");
    expect(calls[0]!.init.credentials).toBe("omit");
    await expect(api.addAddress("x", "")).rejects.toThrow("Enter an address");
    await expect(api.me()).rejects.toMatchObject({ status: 401 });
    await api.signIn("id", "n");
    expect((calls.at(-1)!.init.headers as Record<string, string>).authorization).toBeUndefined();
    expect(recordValue({ type: "MX", value: "mx.example", priority: 10 })).toBe("10 mx.example");
  });
});
