/** Remembers a ?ref= code across sign-up (dependency-free). It's redeemed on the billing page. */
const KEY = "referral_code";
const VALID = /^[A-Za-z0-9]{4,32}$/;

export function captureReferral(search = window.location.search) {
  const ref = new URLSearchParams(search).get("ref");
  if (ref && VALID.test(ref)) {
    try {
      localStorage.setItem(KEY, ref.toUpperCase());
    } catch {}
  }
}

export function pendingReferral(): string | null {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

export function clearReferral() {
  try {
    localStorage.removeItem(KEY);
  } catch {}
}
