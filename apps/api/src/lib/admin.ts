type AdminEnv = Pick<CloudflareBindings, "ADMIN_EMAILS">;

/** The configured admin emails, lowercased. Empty (nobody is an admin) when unset. */
export function adminEmails(env: AdminEnv): Set<string> {
  return new Set(
    (env.ADMIN_EMAILS ?? "")
      .split(",")
      .map((email) => email.trim().toLowerCase())
      .filter(Boolean),
  );
}

/**
 * Whether this user may use the admin dashboard. The email must be verified:
 * sign-up doesn't require verification, so otherwise anyone could register an
 * admin's address and walk in.
 */
export function isAdmin(env: AdminEnv, user: { email: string; emailVerified: boolean }): boolean {
  return user.emailVerified && adminEmails(env).has(user.email.trim().toLowerCase());
}
