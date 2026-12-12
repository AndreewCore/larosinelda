CREATE TABLE `login_failures` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`bucket` text NOT NULL,
	`failed_at` integer NOT NULL,
	CONSTRAINT "login_failures_bucket_hex" CHECK(length("login_failures"."bucket") = 64 AND "login_failures"."bucket" NOT GLOB '*[^0-9a-f]*')
);
--> statement-breakpoint
CREATE INDEX `login_failures_bucket_failed_at_idx` ON `login_failures` (`bucket`,`failed_at`);--> statement-breakpoint
CREATE INDEX `login_failures_failed_at_idx` ON `login_failures` (`failed_at`);