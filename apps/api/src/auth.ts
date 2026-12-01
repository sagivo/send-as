import { stripe } from "@better-auth/stripe";
import { brand, PAID_PLANS } from "@fast/shared";
import { betterAuth } from "better-auth/minimal";
import { admin } from "better-auth/plugins/admin";
import { APIError } from "better-auth/api";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { eq, or } from "drizzle-orm";
import { getDb } from "./db";
import * as schema from "./db/schema";
import { capture, getBrowserIdentity, identify } from "./lib/analytics";
import { syncCredits } from "./lib/credits";
import { sendEmail } from "./lib/email";
import { rewardReferrer } from "./lib/referrals";
import { createStripe } from "./lib/stripe";
import { resetPasswordEmail, verifyEmail, welcomeEmail } from "./emails";

type Env = CloudflareBindings;
type WaitUntil = (promise: Promise<unknown>) => void;

/**
 * Better Auth configuration. Pure factory (no `cloudflare:workers` import) so
 * the Better Auth CLI can load it too — see auth.cli.ts.
 */
export function createAuth(env: Env, waitUntil: WaitUntil = () => {}) {
  const background = (promise: Promise<unknown>) =>
    waitUntil(promise.catch((error) => console.error("[background]", error)));

  const db = getDb(env.DB);

  // Billing is optional in development: without a Stripe key the plugin (and
  // its /api/auth/subscription/* endpoints) are simply not mounted.
  const stripeClient = createStripe(env);

  const billing =
    stripeClient &&
    stripe({
      stripeClient,
      stripeWebhookSecret: env.STRIPE_WEBHOOK_SECRET,
      // Pay the referrer after their referral's first real payment. Throwing
      // makes Stripe retry the webhook; the reward is idempotent.
      onEvent: async (event) => {
        if (event.type !== "invoice.paid") return;
        const invoice = event.data.object;
        const customerId = typeof invoice.customer === "string" ? invoice.customer : invoice.customer?.id;
        if (!customerId || !invoice.amount_paid) return;
        const [payer] = await db
          .select({ id: schema.user.id })
          .from(schema.user)
          .where(eq(schema.user.stripeCustomerId, customerId));
        const referrerId = payer && (await rewardReferrer(db, payer.id));
        if (referrerId) {
          background(syncCredits(stripeClient, db, referrerId));
          background(
            capture(env, { distinctId: referrerId, event: "referral_rewarded", properties: { referee: payer.id } }),
          );
        }
      },
      // Customers are created lazily at first checkout, keeping signup fast.
      createCustomerOnSignUp: false,
      subscription: {
        enabled: true,
        // Resolved per request so a missing price ID only breaks checkout.
        plans: async () =>
          PAID_PLANS.map((plan) => ({
            name: plan.id,
            priceId: getPriceId(env, plan.id),
            limits: plan.limits,
          })),
        getCheckoutSessionParams: async ({ user }) => {
          // The Stripe customer exists by now. Put any credits (admin grants,
          // referral rewards) on its balance so the first invoice uses them. If
          // that fails, fail the checkout rather than charge the full price.
          try {
            await syncCredits(stripeClient, db, user.id);
          } catch (error) {
            console.error("[credits] sync at checkout failed", error);
            throw new APIError("SERVICE_UNAVAILABLE", {
              message: "We couldn't apply your account credit. Please try again in a moment.",
            });
          }
          return {
            params: {
              allow_promotion_codes: true,
              billing_address_collection: "auto",
            },
          };
        },
        onSubscriptionComplete: async ({ subscription, plan }) => {
          background(
            capture(env, {
              distinctId: subscription.referenceId,
              event: "subscription_started",
              properties: { plan: plan.name },
            }),
          );
        },
        // Scheduled to end at period end (the user can still resume).
        onSubscriptionCancel: async ({ subscription }) => {
          background(
            capture(env, {
              distinctId: subscription.referenceId,
              event: "subscription_canceled",
              properties: { plan: subscription.plan },
            }),
          );
        },
        // Actually ended: period over, immediate cancel, or payment failure.
        onSubscriptionDeleted: async ({ subscription }) => {
          background(
            capture(env, {
              distinctId: subscription.referenceId,
              event: "subscription_ended",
              properties: { plan: subscription.plan, status: subscription.status },
            }),
          );
        },
      },
    });

  return betterAuth({
    appName: brand.name,
    baseURL: env.APP_URL,
    basePath: "/api/auth",
    secret: env.BETTER_AUTH_SECRET,
    trustedOrigins: [env.APP_URL],
    database: drizzleAdapter(db, { provider: "sqlite", schema }),

    emailAndPassword: {
      enabled: true,
      minPasswordLength: 8,
      maxPasswordLength: 128,
      // Users can sign in right away; the dashboard nudges them to verify.
      // Flip to true to block sign-in until the email is verified.
      requireEmailVerification: false,
      revokeSessionsOnPasswordReset: true,
      sendResetPassword: async ({ user, url }) => {
        background(
          sendEmail(env, {
            to: user.email,
            ...resetPasswordEmail({ name: user.name, url }),
          }),
        );
      },
    },

    emailVerification: {
      sendOnSignUp: true,
      autoSignInAfterVerification: true,
      expiresIn: 60 * 60 * 24,
      sendVerificationEmail: async ({ user, url }) => {
        background(
          sendEmail(env, {
            to: user.email,
            ...verifyEmail({ name: user.name, url }),
          }),
        );
      },
      afterEmailVerification: async (user) => {
        background(
          sendEmail(env, {
            to: user.email,
            ...welcomeEmail({ name: user.name, appUrl: env.APP_URL }),
          }),
        );
      },
    },

    socialProviders: env.GOOGLE_CLIENT_ID
      ? {
          google: {
            clientId: env.GOOGLE_CLIENT_ID,
            clientSecret: env.GOOGLE_CLIENT_SECRET,
            prompt: "select_account",
          },
        }
      : {},

    account: {
      // Signing in with Google using an existing email links the accounts.
      accountLinking: { enabled: true, trustedProviders: ["google"] },
    },

    user: {
      deleteUser: {
        enabled: true,
        beforeDelete: async (user) => {
          // Stop billing before the account disappears. Deleting the Stripe
          // customer cancels all of its subscriptions immediately, whatever
          // state our copy in D1 is in. If Stripe is unreachable this throws
          // and the account is kept, so nobody is charged without an account.
          // Plugin fields disappear from the parsed user if billing is
          // disabled. D1 remains the source of truth for existing customers.
          const stored = await db
            .select({ stripeCustomerId: schema.user.stripeCustomerId })
            .from(schema.user)
            .where(eq(schema.user.id, user.id))
            .get();
          const customerId = stored?.stripeCustomerId;
          if (customerId) {
            if (!stripeClient) {
              throw new APIError("SERVICE_UNAVAILABLE", {
                message: "Billing is temporarily unavailable. Please try deleting your account later.",
              });
            }
            try {
              await stripeClient.customers.del(customerId);
            } catch (error) {
              if ((error as { code?: string }).code !== "resource_missing") throw error;
            }
          }
          // Remove the user's uploads.
          let cursor: string | undefined;
          do {
            const listed = await env.STORAGE.list({ prefix: `avatars/${user.id}/`, cursor });
            if (listed.objects.length) await env.STORAGE.delete(listed.objects.map((o) => o.key));
            cursor = listed.truncated ? listed.cursor : undefined;
          } while (cursor);
        },
        // These tables reference the user without a foreign key.
        afterDelete: async (user) => {
          await db.batch([
            db.delete(schema.subscription).where(eq(schema.subscription.referenceId, user.id)),
            db.delete(schema.credit).where(eq(schema.credit.userId, user.id)),
            db.delete(schema.referralCode).where(eq(schema.referralCode.userId, user.id)),
            db
              .delete(schema.referral)
              .where(or(eq(schema.referral.refereeId, user.id), eq(schema.referral.referrerId, user.id))),
          ]);
        },
      },
    },

    session: {
      expiresIn: 60 * 60 * 24 * 30,
      updateAge: 60 * 60 * 24,
      // Every request checks the session in D1 (one indexed read), so signing
      // out other devices or changing a password takes effect immediately.
      // `cookieCache` would skip that read but keep revoked sessions alive for
      // its maxAge — only enable it if you accept that trade-off.
      cookieCache: { enabled: false },
    },

    databaseHooks: {
      user: {
        create: {
          after: async (user, ctx) => {
            background(
              capture(env, {
                distinctId: user.id,
                event: "user_signed_up",
                properties: {
                  // The OAuth callback is /callback/:id, e.g. "google".
                  method: ctx?.params?.id ?? "email",
                  $session_id: getBrowserIdentity(env, ctx?.headers)?.sessionId,
                  $set: { email: user.email, name: user.name },
                },
              }),
            );
            // Google sign-ups arrive already verified, so welcome them now.
            if (user.emailVerified) {
              background(
                sendEmail(env, {
                  to: user.email,
                  ...welcomeEmail({ name: user.name, appUrl: env.APP_URL }),
                }),
              );
            }
          },
        },
      },
      session: {
        create: {
          // Every sign-up and sign-in (email, Google, verification link)
          // creates a session: link the visitor's anonymous analytics ID to
          // the account here.
          after: async (session, ctx) => {
            background(identify(env, session.userId, ctx?.headers));
          },
        },
      },
    },

    // Rate limiting is done with Cloudflare's native binding (see index.ts).
    rateLimit: { enabled: false },

    advanced: {
      // Load the session and its user in one D1 query instead of two.
      database: { joins: true },
      ipAddress: { ipAddressHeaders: ["cf-connecting-ip", "x-forwarded-for"] },
      backgroundTasks: { handler: background },
    },

    plugins: [
      // Provides the banned-user fields and refuses sign-in for deactivated
      // accounts. Admin access itself is decided by ADMIN_EMAILS (see
      // middleware/admin.ts); no one is ever given the plugin's own "admin" role.
      admin({
        bannedUserMessage: "This account has been deactivated. Contact support if you think this is a mistake.",
      }),
      ...(billing ? [billing] : []),
    ],
  });
}

export type Auth = ReturnType<typeof createAuth>;
export type Session = Auth["$Infer"]["Session"];

function getPriceId(env: Env, planId: string): string {
  const key = `STRIPE_PRICE_${planId.toUpperCase()}` as keyof Env;
  const value = env[key];
  if (typeof value !== "string" || !value) {
    throw new Error(`Missing ${key} for plan "${planId}". Add it to .dev.vars / wrangler secrets.`);
  }
  return value;
}
