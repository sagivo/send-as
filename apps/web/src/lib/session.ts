import type { Me } from "@fast/shared";
import { resetAnalytics } from "./analytics";
import { api } from "./api";
import { authClient } from "./auth-client";
import { setAuthHint } from "./auth-hint";
import { toast } from "./toast";

export { hasAuthHint, setAuthHint } from "./auth-hint";

let mePromise: Promise<Me> | undefined;

/** Current user, plan and providers. Shared across all scripts on the page. */
export function getMe({ refresh = false } = {}): Promise<Me> {
  if (!mePromise || refresh) {
    mePromise = api<Me>("/me").catch((error) => {
      mePromise = undefined; // don't cache failures; the next call retries
      throw error;
    });
  }
  return mePromise;
}

export async function signOut() {
  const { error } = await authClient.signOut().catch(() => ({ error: true }));
  if (error) {
    toast("Couldn't sign out. Check your connection and try again.", "error");
    return;
  }
  setAuthHint(false);
  await resetAnalyticsQuickly();
  window.location.replace("/");
}

/** Fresh anonymous analytics ID for the next person, without delaying sign-out much. */
export function resetAnalyticsQuickly() {
  return Promise.race([resetAnalytics().catch(() => {}), new Promise((resolve) => setTimeout(resolve, 1000))]);
}
