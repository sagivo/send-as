-- Lookups Better Auth's generated schema doesn't index. Without these, every
-- /api/me and requirePlan() scans the subscription table, and Stripe webhooks
-- scan subscription and user (D1 bills per row read).
CREATE INDEX IF NOT EXISTS `subscription_reference_id_idx` ON `subscription` (`reference_id`);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `subscription_stripe_subscription_id_idx` ON `subscription` (`stripe_subscription_id`);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `user_stripe_customer_id_idx` ON `user` (`stripe_customer_id`);
