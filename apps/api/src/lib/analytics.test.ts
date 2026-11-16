import { afterAll, afterEach, describe, expect, mock, test } from "bun:test";
import { getBrowserIdentity, identify } from "./analytics";

const env = { POSTHOG_KEY: "phc_test", POSTHOG_HOST: "https://ph.example" };

/** Cookie the way posthog-js writes it (URL-encoded JSON). */
function headersWith(props: Record<string, unknown>, name = `ph_${env.POSTHOG_KEY}_posthog`) {
  return new Headers({
    cookie: `better-auth.session_token=abc; ${name}=${encodeURIComponent(JSON.stringify(props))}; theme=dark`,
  });
}

const anonymous = {
  distinct_id: "019a-anon",
  $device_id: "019a-anon",
  $user_state: "anonymous",
  $sesid: [1763200000000, "019a-session", 1763190000000],
};

describe("getBrowserIdentity", () => {
  test("reads the anonymous ID and session from the posthog-js cookie", () => {
    expect(getBrowserIdentity(env, headersWith(anonymous))).toEqual({
      distinctId: "019a-anon",
      identified: false,
      sessionId: "019a-session",
    });
  });

  test("flags identified browsers", () => {
    const identity = getBrowserIdentity(env, headersWith({ distinct_id: "user_1", $user_state: "identified" }));
    expect(identity).toEqual({ distinctId: "user_1", identified: true, sessionId: undefined });
  });

  test("ignores missing, foreign and malformed cookies", () => {
    expect(getBrowserIdentity(env, new Headers())).toBeNull();
    expect(getBrowserIdentity(env, null)).toBeNull();
    expect(getBrowserIdentity(env, headersWith(anonymous, "ph_phc_other_posthog"))).toBeNull();
    expect(getBrowserIdentity(env, new Headers({ cookie: "ph_phc_test_posthog=%7Bnot-json" }))).toBeNull();
    expect(getBrowserIdentity({ ...env, POSTHOG_KEY: "" }, headersWith(anonymous))).toBeNull();
  });
});

describe("identify", () => {
  const realFetch = globalThis.fetch;
  const fetchMock = mock(async (_url: string, _init: RequestInit) => new Response("{}"));
  globalThis.fetch = fetchMock as unknown as typeof fetch;
  afterEach(() => fetchMock.mockClear());
  afterAll(() => {
    globalThis.fetch = realFetch;
  });

  test("merges the anonymous browser ID into the user", async () => {
    await identify(env, "user_1", headersWith(anonymous));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe("https://ph.example/i/v0/e/");
    expect(JSON.parse(String(init.body))).toMatchObject({
      api_key: "phc_test",
      event: "$identify",
      distinct_id: "user_1",
      properties: { $anon_distinct_id: "019a-anon", $session_id: "019a-session" },
    });
  });

  test("skips browsers that are already identified or have no cookie", async () => {
    await identify(env, "user_1", headersWith({ distinct_id: "user_2", $user_state: "identified" }));
    await identify(env, "user_1", headersWith({ ...anonymous, distinct_id: "user_1" }));
    await identify(env, "user_1", new Headers());
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
