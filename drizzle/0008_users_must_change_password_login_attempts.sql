-- D-043, additive only (expand/contract, D-037): v1.3.3 keeps working between this migration and the deploy.
-- Hand-written ADD COLUMN instead of drizzle-kit's table rebuild: the rebuild would DROP `users` (sessions
-- reference it) and its copy selected a column that does not exist yet. Existing users get 0.
ALTER TABLE `users` ADD COLUMN `must_change_password` integer DEFAULT 0 NOT NULL CONSTRAINT "users_must_change_password_bool" CHECK(`must_change_password` IN (0, 1));
--> statement-breakpoint
CREATE TABLE `login_attempts` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`key_kind` text NOT NULL,
	`key` text NOT NULL,
	`at` integer NOT NULL,
	`success` integer NOT NULL,
	CONSTRAINT "login_attempts_key_kind_check" CHECK("login_attempts"."key_kind" IN ('email', 'ip')),
	CONSTRAINT "login_attempts_key_hex" CHECK(length("login_attempts"."key") = 64 AND "login_attempts"."key" NOT GLOB '*[^0-9a-f]*'),
	CONSTRAINT "login_attempts_success_bool" CHECK("login_attempts"."success" IN (0, 1))
);
--> statement-breakpoint
CREATE INDEX `login_attempts_kind_key_at_idx` ON `login_attempts` (`key_kind`,`key`,`at`);--> statement-breakpoint
CREATE INDEX `login_attempts_at_idx` ON `login_attempts` (`at`);
