import { stripeClient } from "@better-auth/stripe/client";
import { createAuthClient } from "better-auth/client";

/**
 * Better Auth browser client. Requests go to /api/auth on the same origin
 * (proxied to the API Worker), so session cookies are first-party.
 */
export const authClient = createAuthClient({
  basePath: "/api/auth",
  plugins: [stripeClient({ subscription: true })],
});

type Result<T> = { data: T | null; error: { message?: string; status: number; code?: string } | null };

export class AuthError extends Error {
  constructor(
    message: string,
    public status: number,
    public code?: string,
  ) {
    super(message);
  }
}

/** Turns Better Auth's `{ data, error }` result into a value or a thrown AuthError. */
export async function unwrap<T>(promise: Promise<Result<T>>): Promise<T> {
  let result: Result<T>;
  try {
    result = await promise;
  } catch {
    throw new AuthError("You appear to be offline. Check your connection and try again.", 0);
  }
  const { data, error } = result;
  if (error) {
    // A bare 404 means the endpoint isn't mounted (e.g. no Stripe keys yet);
    // coded 404s (CUSTOMER_NOT_FOUND…) are real errors worth showing.
    const notConfigured = error.status === 404 && (!error.code || error.code === "PROVIDER_NOT_FOUND");
    const message = notConfigured
      ? "This feature isn't configured yet."
      : error.message || "Something went wrong. Please try again.";
    throw new AuthError(message, error.status, error.code);
  }
  return data as T;
}
