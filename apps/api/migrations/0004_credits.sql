CREATE TABLE `credit` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`amount` integer NOT NULL,
	`kind` text NOT NULL,
	`note` text,
	`created_by` text,
	`dedupe_key` text,
	`synced_at` integer,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `credit_user_idx` ON `credit` (`user_id`,`created_at`);--> statement-breakpoint
CREATE UNIQUE INDEX `credit_dedupe_idx` ON `credit` (`dedupe_key`);--> statement-breakpoint
CREATE TABLE `referral` (
	`referee_id` text PRIMARY KEY NOT NULL,
	`referrer_id` text NOT NULL,
	`rewarded_at` integer,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `referral_referrer_idx` ON `referral` (`referrer_id`);--> statement-breakpoint
CREATE TABLE `referral_code` (
	`user_id` text PRIMARY KEY NOT NULL,
	`code` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `referral_code_idx` ON `referral_code` (`code`);