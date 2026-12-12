CREATE TABLE `sessions` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`token_hash` text NOT NULL,
	`user_id` integer NOT NULL,
	`created_at` integer DEFAULT (CAST(unixepoch('subsec') * 1000 AS INTEGER)) NOT NULL,
	`expires_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "sessions_token_hash_hex" CHECK(length("sessions"."token_hash") = 64 AND "sessions"."token_hash" NOT GLOB '*[^0-9a-f]*'),
	CONSTRAINT "sessions_expiry_after_creation" CHECK("sessions"."expires_at" > "sessions"."created_at")
);
--> statement-breakpoint
CREATE UNIQUE INDEX `sessions_token_hash_unique` ON `sessions` (`token_hash`);--> statement-breakpoint
CREATE INDEX `sessions_user_id_idx` ON `sessions` (`user_id`);--> statement-breakpoint
CREATE INDEX `sessions_expires_at_idx` ON `sessions` (`expires_at`);--> statement-breakpoint
CREATE TABLE `users` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`email` text NOT NULL,
	`name` text NOT NULL,
	`role` text NOT NULL,
	`password_hash` text NOT NULL,
	`active` integer DEFAULT true NOT NULL,
	`created_at` integer DEFAULT (CAST(unixepoch('subsec') * 1000 AS INTEGER)) NOT NULL,
	`updated_at` integer DEFAULT (CAST(unixepoch('subsec') * 1000 AS INTEGER)) NOT NULL,
	CONSTRAINT "users_role_check" CHECK("users"."role" IN ('ADMIN', 'CASHIER')),
	CONSTRAINT "users_email_normalized" CHECK("users"."email" = lower(trim("users"."email")) AND length("users"."email") BETWEEN 3 AND 254),
	CONSTRAINT "users_name_not_blank" CHECK(length(trim("users"."name")) > 0),
	CONSTRAINT "users_password_hash_format" CHECK("users"."password_hash" LIKE 'scrypt$%'),
	CONSTRAINT "users_active_bool" CHECK("users"."active" IN (0, 1))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `users_email_unique` ON `users` (`email`);--> statement-breakpoint
CREATE TABLE `promotions` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`title` text NOT NULL,
	`description` text,
	`image_url` text,
	`starts_at` integer,
	`ends_at` integer,
	`active` integer DEFAULT true NOT NULL,
	`sort_order` integer DEFAULT 0 NOT NULL,
	`created_at` integer DEFAULT (CAST(unixepoch('subsec') * 1000 AS INTEGER)) NOT NULL,
	`updated_at` integer DEFAULT (CAST(unixepoch('subsec') * 1000 AS INTEGER)) NOT NULL,
	CONSTRAINT "promotions_title_not_blank" CHECK(length(trim("promotions"."title")) > 0),
	CONSTRAINT "promotions_active_bool" CHECK("promotions"."active" IN (0, 1)),
	CONSTRAINT "promotions_window_order" CHECK("promotions"."starts_at" IS NULL OR "promotions"."ends_at" IS NULL OR "promotions"."ends_at" >= "promotions"."starts_at")
);
--> statement-breakpoint
CREATE INDEX `promotions_active_idx` ON `promotions` (`active`,`sort_order`);--> statement-breakpoint
CREATE TABLE `settings` (
	`id` integer PRIMARY KEY NOT NULL,
	`iva_rate_bp` integer DEFAULT 1500 NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`updated_at` integer DEFAULT (CAST(unixepoch('subsec') * 1000 AS INTEGER)) NOT NULL,
	`updated_by` integer,
	FOREIGN KEY (`updated_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "settings_single_row" CHECK("settings"."id" = 1),
	CONSTRAINT "settings_iva_rate_range" CHECK("settings"."iva_rate_bp" BETWEEN 0 AND 10000),
	CONSTRAINT "settings_version_positive" CHECK("settings"."version" >= 1)
);
--> statement-breakpoint
CREATE TABLE `shop_info` (
	`id` integer PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`tagline` text,
	`about` text,
	`address` text,
	`phone` text,
	`whatsapp` text,
	`email` text,
	`opening_hours` text,
	`instagram_url` text,
	`facebook_url` text,
	`tiktok_url` text,
	`hero_image_url` text,
	`updated_at` integer DEFAULT (CAST(unixepoch('subsec') * 1000 AS INTEGER)) NOT NULL,
	`updated_by` integer,
	FOREIGN KEY (`updated_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "shop_info_single_row" CHECK("shop_info"."id" = 1),
	CONSTRAINT "shop_info_name_not_blank" CHECK(length(trim("shop_info"."name")) > 0)
);
--> statement-breakpoint
CREATE TABLE `categories` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name` text NOT NULL,
	`slug` text NOT NULL,
	`active` integer DEFAULT true NOT NULL,
	`sort_order` integer DEFAULT 0 NOT NULL,
	`created_at` integer DEFAULT (CAST(unixepoch('subsec') * 1000 AS INTEGER)) NOT NULL,
	`updated_at` integer DEFAULT (CAST(unixepoch('subsec') * 1000 AS INTEGER)) NOT NULL,
	CONSTRAINT "categories_name_not_blank" CHECK(length(trim("categories"."name")) > 0),
	CONSTRAINT "categories_slug_format" CHECK(length("categories"."slug") > 0 AND "categories"."slug" NOT GLOB '*[^a-z0-9-]*'),
	CONSTRAINT "categories_active_bool" CHECK("categories"."active" IN (0, 1))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `categories_slug_unique` ON `categories` (`slug`);--> statement-breakpoint
CREATE TABLE `products` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`category_id` integer NOT NULL,
	`name` text NOT NULL,
	`description` text,
	`price_cents` integer NOT NULL,
	`image_url` text,
	`active` integer DEFAULT true NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`created_at` integer DEFAULT (CAST(unixepoch('subsec') * 1000 AS INTEGER)) NOT NULL,
	`updated_at` integer DEFAULT (CAST(unixepoch('subsec') * 1000 AS INTEGER)) NOT NULL,
	FOREIGN KEY (`category_id`) REFERENCES `categories`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "products_name_not_blank" CHECK(length(trim("products"."name")) > 0),
	CONSTRAINT "products_price_non_negative" CHECK("products"."price_cents" >= 0),
	CONSTRAINT "products_active_bool" CHECK("products"."active" IN (0, 1)),
	CONSTRAINT "products_version_positive" CHECK("products"."version" >= 1)
);
--> statement-breakpoint
CREATE INDEX `products_category_idx` ON `products` (`category_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `products_category_name_unique` ON `products` (`category_id`,`name`);--> statement-breakpoint
CREATE TABLE `checkout_operations` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`idempotency_key` text NOT NULL,
	`request_hash` text NOT NULL,
	`cashier_id` integer NOT NULL,
	`state` text DEFAULT 'PROCESSING' NOT NULL,
	`generation` integer DEFAULT 1 NOT NULL,
	`lease_expires_at_ms` integer NOT NULL,
	`result_status` integer,
	`result_body` text,
	`sale_id` integer,
	`created_at` integer DEFAULT (CAST(unixepoch('subsec') * 1000 AS INTEGER)) NOT NULL,
	`updated_at` integer DEFAULT (CAST(unixepoch('subsec') * 1000 AS INTEGER)) NOT NULL,
	FOREIGN KEY (`cashier_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`sale_id`) REFERENCES `sales`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "checkout_operations_state_check" CHECK("checkout_operations"."state" IN ('PROCESSING', 'COMPLETED', 'REJECTED', 'FAILED')),
	CONSTRAINT "checkout_operations_key_length" CHECK(length("checkout_operations"."idempotency_key") BETWEEN 8 AND 128),
	CONSTRAINT "checkout_operations_request_hash_hex" CHECK(length("checkout_operations"."request_hash") = 64 AND "checkout_operations"."request_hash" NOT GLOB '*[^0-9a-f]*'),
	CONSTRAINT "checkout_operations_generation_positive" CHECK("checkout_operations"."generation" >= 1),
	CONSTRAINT "checkout_operations_terminal_has_result" CHECK("checkout_operations"."state" = 'PROCESSING' OR ("checkout_operations"."result_body" IS NOT NULL AND "checkout_operations"."result_status" IS NOT NULL)),
	CONSTRAINT "checkout_operations_sale_iff_completed" CHECK(("checkout_operations"."state" = 'COMPLETED') = ("checkout_operations"."sale_id" IS NOT NULL))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `checkout_operations_idempotency_key_unique` ON `checkout_operations` (`idempotency_key`);--> statement-breakpoint
CREATE UNIQUE INDEX `checkout_operations_sale_id_unique` ON `checkout_operations` (`sale_id`);--> statement-breakpoint
CREATE INDEX `checkout_operations_state_lease_idx` ON `checkout_operations` (`state`,`lease_expires_at_ms`);--> statement-breakpoint
CREATE TABLE `customers` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`id_type` text NOT NULL,
	`id_number` text NOT NULL,
	`name` text NOT NULL,
	`created_at` integer DEFAULT (CAST(unixepoch('subsec') * 1000 AS INTEGER)) NOT NULL,
	`updated_at` integer DEFAULT (CAST(unixepoch('subsec') * 1000 AS INTEGER)) NOT NULL,
	CONSTRAINT "customers_id_type_check" CHECK("customers"."id_type" IN ('CEDULA', 'RUC')),
	CONSTRAINT "customers_id_number_format" CHECK("customers"."id_number" NOT GLOB '*[^0-9]*' AND (("customers"."id_type" = 'CEDULA' AND length("customers"."id_number") = 10) OR ("customers"."id_type" = 'RUC' AND length("customers"."id_number") = 13))),
	CONSTRAINT "customers_name_not_blank" CHECK(length(trim("customers"."name")) > 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `customers_id_unique` ON `customers` (`id_type`,`id_number`);--> statement-breakpoint
CREATE TABLE `invoice_sequence` (
	`id` integer PRIMARY KEY NOT NULL,
	`establishment` text DEFAULT '001' NOT NULL,
	`emission_point` text DEFAULT '001' NOT NULL,
	`last_value` integer DEFAULT 0 NOT NULL,
	CONSTRAINT "invoice_sequence_single_row" CHECK("invoice_sequence"."id" = 1),
	CONSTRAINT "invoice_sequence_establishment_format" CHECK("invoice_sequence"."establishment" GLOB '[0-9][0-9][0-9]'),
	CONSTRAINT "invoice_sequence_emission_point_format" CHECK("invoice_sequence"."emission_point" GLOB '[0-9][0-9][0-9]'),
	CONSTRAINT "invoice_sequence_last_value_range" CHECK("invoice_sequence"."last_value" BETWEEN 0 AND 999999999)
);
--> statement-breakpoint
CREATE TABLE `invoices` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`number` text NOT NULL,
	`sequence_value` integer NOT NULL,
	`sale_id` integer NOT NULL,
	`is_final_consumer` integer DEFAULT true NOT NULL,
	`customer_id_type` text,
	`customer_id_number` text,
	`customer_name` text NOT NULL,
	`subtotal_cents` integer NOT NULL,
	`discount_cents` integer NOT NULL,
	`iva_cents` integer NOT NULL,
	`total_cents` integer NOT NULL,
	`iva_rate_bp` integer NOT NULL,
	`payment_method` text NOT NULL,
	`status` text DEFAULT 'ISSUED' NOT NULL,
	`void_reason` text,
	`voided_at` integer,
	`voided_by` integer,
	`issued_at` integer DEFAULT (CAST(unixepoch('subsec') * 1000 AS INTEGER)) NOT NULL,
	FOREIGN KEY (`sale_id`) REFERENCES `sales`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`voided_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "invoices_status_check" CHECK("invoices"."status" IN ('ISSUED', 'VOIDED')),
	CONSTRAINT "invoices_payment_method_check" CHECK("invoices"."payment_method" IN ('CASH', 'TEST_CARD', 'TRANSFER')),
	CONSTRAINT "invoices_number_format" CHECK("invoices"."number" GLOB '[0-9][0-9][0-9]-[0-9][0-9][0-9]-[0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9]'),
	CONSTRAINT "invoices_sequence_positive" CHECK("invoices"."sequence_value" >= 1),
	CONSTRAINT "invoices_final_consumer_bool" CHECK("invoices"."is_final_consumer" IN (0, 1)),
	CONSTRAINT "invoices_customer_snapshot" CHECK(("invoices"."is_final_consumer" = 1 AND "invoices"."customer_id_type" IS NULL AND "invoices"."customer_id_number" IS NULL) OR ("invoices"."is_final_consumer" = 0 AND "invoices"."customer_id_type" IN ('CEDULA', 'RUC') AND "invoices"."customer_id_number" IS NOT NULL)),
	CONSTRAINT "invoices_amounts_non_negative" CHECK("invoices"."subtotal_cents" >= 0 AND "invoices"."discount_cents" >= 0 AND "invoices"."iva_cents" >= 0 AND "invoices"."total_cents" >= 0),
	CONSTRAINT "invoices_total_identity" CHECK("invoices"."total_cents" = "invoices"."subtotal_cents" - "invoices"."discount_cents" + "invoices"."iva_cents"),
	CONSTRAINT "invoices_iva_rate_range" CHECK("invoices"."iva_rate_bp" BETWEEN 0 AND 10000),
	CONSTRAINT "invoices_void_requires_reason" CHECK("invoices"."status" <> 'VOIDED' OR ("invoices"."void_reason" IS NOT NULL AND length(trim("invoices"."void_reason")) > 0 AND "invoices"."voided_at" IS NOT NULL AND "invoices"."voided_by" IS NOT NULL)),
	CONSTRAINT "invoices_issued_has_no_void_fields" CHECK("invoices"."status" = 'VOIDED' OR ("invoices"."void_reason" IS NULL AND "invoices"."voided_at" IS NULL AND "invoices"."voided_by" IS NULL))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `invoices_number_unique` ON `invoices` (`number`);--> statement-breakpoint
CREATE UNIQUE INDEX `invoices_sequence_value_unique` ON `invoices` (`sequence_value`);--> statement-breakpoint
CREATE UNIQUE INDEX `invoices_sale_id_unique` ON `invoices` (`sale_id`);--> statement-breakpoint
CREATE INDEX `invoices_issued_at_idx` ON `invoices` (`issued_at`);--> statement-breakpoint
CREATE TABLE `payment_attempts` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`operation_id` integer NOT NULL,
	`operation_generation` integer NOT NULL,
	`method` text NOT NULL,
	`amount_cents` integer NOT NULL,
	`simulated_decision` text,
	`decline_code` text,
	`status` text DEFAULT 'PENDING' NOT NULL,
	`failure_code` text,
	`sale_id` integer,
	`tendered_cents` integer,
	`change_cents` integer,
	`test_card_id` text,
	`transfer_reference` text,
	`created_at` integer DEFAULT (CAST(unixepoch('subsec') * 1000 AS INTEGER)) NOT NULL,
	`updated_at` integer DEFAULT (CAST(unixepoch('subsec') * 1000 AS INTEGER)) NOT NULL,
	FOREIGN KEY (`operation_id`) REFERENCES `checkout_operations`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`sale_id`) REFERENCES `sales`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "payment_attempts_method_check" CHECK("payment_attempts"."method" IN ('CASH', 'TEST_CARD', 'TRANSFER')),
	CONSTRAINT "payment_attempts_status_check" CHECK("payment_attempts"."status" IN ('PENDING', 'APPROVED', 'REJECTED', 'CHECKOUT_FAILED')),
	CONSTRAINT "payment_attempts_decision_check" CHECK("payment_attempts"."simulated_decision" IS NULL OR "payment_attempts"."simulated_decision" IN ('APPROVED', 'DECLINED')),
	CONSTRAINT "payment_attempts_failure_code_check" CHECK("payment_attempts"."failure_code" IS NULL OR "payment_attempts"."failure_code" IN ('INSUFFICIENT_STOCK', 'CATALOG_CHANGED', 'DB_ERROR', 'TIME_BUDGET_EXCEEDED', 'INTERRUPTED')),
	CONSTRAINT "payment_attempts_test_card_check" CHECK("payment_attempts"."test_card_id" IS NULL OR "payment_attempts"."test_card_id" IN ('DEMO_APPROVED', 'DEMO_DECLINED_FUNDS', 'DEMO_DECLINED_BLOCKED')),
	CONSTRAINT "payment_attempts_generation_positive" CHECK("payment_attempts"."operation_generation" >= 1),
	CONSTRAINT "payment_attempts_amount_non_negative" CHECK("payment_attempts"."amount_cents" >= 0),
	CONSTRAINT "payment_attempts_approved_has_sale" CHECK("payment_attempts"."status" <> 'APPROVED' OR ("payment_attempts"."sale_id" IS NOT NULL AND "payment_attempts"."simulated_decision" = 'APPROVED')),
	CONSTRAINT "payment_attempts_sale_only_if_approved" CHECK("payment_attempts"."sale_id" IS NULL OR "payment_attempts"."status" = 'APPROVED'),
	CONSTRAINT "payment_attempts_rejected_is_declined" CHECK("payment_attempts"."status" <> 'REJECTED' OR "payment_attempts"."simulated_decision" = 'DECLINED'),
	CONSTRAINT "payment_attempts_failure_iff_checkout_failed" CHECK(("payment_attempts"."status" = 'CHECKOUT_FAILED') = ("payment_attempts"."failure_code" IS NOT NULL)),
	CONSTRAINT "payment_attempts_test_card_iff_method" CHECK(("payment_attempts"."method" = 'TEST_CARD') = ("payment_attempts"."test_card_id" IS NOT NULL)),
	CONSTRAINT "payment_attempts_transfer_iff_method" CHECK(("payment_attempts"."method" = 'TRANSFER') = ("payment_attempts"."transfer_reference" IS NOT NULL)),
	CONSTRAINT "payment_attempts_cash_fields" CHECK(("payment_attempts"."method" = 'CASH') = ("payment_attempts"."tendered_cents" IS NOT NULL AND "payment_attempts"."change_cents" IS NOT NULL)),
	CONSTRAINT "payment_attempts_cash_change_identity" CHECK("payment_attempts"."method" <> 'CASH' OR ("payment_attempts"."tendered_cents" >= "payment_attempts"."amount_cents" AND "payment_attempts"."change_cents" = "payment_attempts"."tendered_cents" - "payment_attempts"."amount_cents"))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `payment_attempts_sale_id_unique` ON `payment_attempts` (`sale_id`);--> statement-breakpoint
CREATE INDEX `payment_attempts_operation_idx` ON `payment_attempts` (`operation_id`);--> statement-breakpoint
CREATE INDEX `payment_attempts_status_idx` ON `payment_attempts` (`status`);--> statement-breakpoint
CREATE TABLE `sale_items` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`sale_id` integer NOT NULL,
	`product_id` integer NOT NULL,
	`product_name` text NOT NULL,
	`category_name` text NOT NULL,
	`product_version` integer NOT NULL,
	`unit_price_cents` integer NOT NULL,
	`quantity` integer NOT NULL,
	`line_subtotal_cents` integer NOT NULL,
	`line_discount_cents` integer DEFAULT 0 NOT NULL,
	`line_total_cents` integer NOT NULL,
	FOREIGN KEY (`sale_id`) REFERENCES `sales`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`product_id`) REFERENCES `products`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "sale_items_quantity_range" CHECK("sale_items"."quantity" BETWEEN 1 AND 99),
	CONSTRAINT "sale_items_unit_price_non_negative" CHECK("sale_items"."unit_price_cents" >= 0),
	CONSTRAINT "sale_items_product_version_positive" CHECK("sale_items"."product_version" >= 1),
	CONSTRAINT "sale_items_subtotal_identity" CHECK("sale_items"."line_subtotal_cents" = "sale_items"."unit_price_cents" * "sale_items"."quantity"),
	CONSTRAINT "sale_items_discount_range" CHECK("sale_items"."line_discount_cents" >= 0 AND "sale_items"."line_discount_cents" <= "sale_items"."line_subtotal_cents"),
	CONSTRAINT "sale_items_total_identity" CHECK("sale_items"."line_total_cents" = "sale_items"."line_subtotal_cents" - "sale_items"."line_discount_cents")
);
--> statement-breakpoint
CREATE INDEX `sale_items_product_idx` ON `sale_items` (`product_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `sale_items_sale_product_unique` ON `sale_items` (`sale_id`,`product_id`);--> statement-breakpoint
CREATE TABLE `sales` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`checkout_operation_id` integer NOT NULL,
	`cashier_id` integer NOT NULL,
	`customer_id` integer,
	`discount_type` text DEFAULT 'NONE' NOT NULL,
	`discount_value` integer DEFAULT 0 NOT NULL,
	`subtotal_cents` integer NOT NULL,
	`discount_cents` integer NOT NULL,
	`iva_cents` integer NOT NULL,
	`total_cents` integer NOT NULL,
	`iva_rate_bp` integer NOT NULL,
	`settings_version` integer NOT NULL,
	`status` text DEFAULT 'COMPLETED' NOT NULL,
	`voided_at` integer,
	`voided_by` integer,
	`created_at` integer DEFAULT (CAST(unixepoch('subsec') * 1000 AS INTEGER)) NOT NULL,
	FOREIGN KEY (`checkout_operation_id`) REFERENCES `checkout_operations`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`cashier_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`customer_id`) REFERENCES `customers`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`voided_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "sales_status_check" CHECK("sales"."status" IN ('COMPLETED', 'VOIDED')),
	CONSTRAINT "sales_discount_type_check" CHECK("sales"."discount_type" IN ('NONE', 'PERCENT', 'AMOUNT')),
	CONSTRAINT "sales_discount_value_range" CHECK(("sales"."discount_type" = 'NONE' AND "sales"."discount_value" = 0) OR ("sales"."discount_type" = 'PERCENT' AND "sales"."discount_value" BETWEEN 1 AND 10000) OR ("sales"."discount_type" = 'AMOUNT' AND "sales"."discount_value" >= 1)),
	CONSTRAINT "sales_amounts_non_negative" CHECK("sales"."subtotal_cents" >= 0 AND "sales"."discount_cents" >= 0 AND "sales"."iva_cents" >= 0 AND "sales"."total_cents" >= 0),
	CONSTRAINT "sales_discount_within_subtotal" CHECK("sales"."discount_cents" <= "sales"."subtotal_cents"),
	CONSTRAINT "sales_total_identity" CHECK("sales"."total_cents" = "sales"."subtotal_cents" - "sales"."discount_cents" + "sales"."iva_cents"),
	CONSTRAINT "sales_iva_rate_range" CHECK("sales"."iva_rate_bp" BETWEEN 0 AND 10000),
	CONSTRAINT "sales_settings_version_positive" CHECK("sales"."settings_version" >= 1),
	CONSTRAINT "sales_void_fields" CHECK(("sales"."status" = 'VOIDED') = ("sales"."voided_at" IS NOT NULL AND "sales"."voided_by" IS NOT NULL))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `sales_checkout_operation_id_unique` ON `sales` (`checkout_operation_id`);--> statement-breakpoint
CREATE INDEX `sales_created_at_idx` ON `sales` (`created_at`);--> statement-breakpoint
CREATE INDEX `sales_cashier_idx` ON `sales` (`cashier_id`);--> statement-breakpoint
CREATE INDEX `sales_status_created_idx` ON `sales` (`status`,`created_at`);--> statement-breakpoint
CREATE TABLE `inventory_movements` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`supply_id` integer NOT NULL,
	`supply_seq` integer NOT NULL,
	`type` text NOT NULL,
	`direction` integer NOT NULL,
	`quantity` integer NOT NULL,
	`balance_after` integer NOT NULL,
	`sale_id` integer,
	`sale_item_id` integer,
	`reverses_movement_id` integer,
	`reason` text,
	`user_id` integer,
	`created_at` integer DEFAULT (CAST(unixepoch('subsec') * 1000 AS INTEGER)) NOT NULL,
	FOREIGN KEY (`supply_id`) REFERENCES `supplies`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`sale_id`) REFERENCES `sales`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`sale_item_id`) REFERENCES `sale_items`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`reverses_movement_id`) REFERENCES `inventory_movements`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "inventory_movements_type_check" CHECK("inventory_movements"."type" IN ('INITIAL', 'IN', 'ADJUST', 'SALE_OUT', 'VOID_RETURN')),
	CONSTRAINT "inventory_movements_direction_check" CHECK("inventory_movements"."direction" IN (1, -1)),
	CONSTRAINT "inventory_movements_quantity_positive" CHECK("inventory_movements"."quantity" > 0),
	CONSTRAINT "inventory_movements_balance_non_negative" CHECK("inventory_movements"."balance_after" >= 0),
	CONSTRAINT "inventory_movements_supply_seq_positive" CHECK("inventory_movements"."supply_seq" >= 1),
	CONSTRAINT "inventory_movements_sale_out_shape" CHECK("inventory_movements"."type" <> 'SALE_OUT' OR ("inventory_movements"."sale_id" IS NOT NULL AND "inventory_movements"."sale_item_id" IS NOT NULL AND "inventory_movements"."direction" = -1)),
	CONSTRAINT "inventory_movements_void_return_shape" CHECK("inventory_movements"."type" <> 'VOID_RETURN' OR ("inventory_movements"."reverses_movement_id" IS NOT NULL AND "inventory_movements"."sale_id" IS NOT NULL AND "inventory_movements"."direction" = 1)),
	CONSTRAINT "inventory_movements_reverses_only_void_return" CHECK("inventory_movements"."reverses_movement_id" IS NULL OR "inventory_movements"."type" = 'VOID_RETURN'),
	CONSTRAINT "inventory_movements_sale_link_only_sale_types" CHECK(("inventory_movements"."sale_id" IS NULL AND "inventory_movements"."sale_item_id" IS NULL) OR "inventory_movements"."type" IN ('SALE_OUT', 'VOID_RETURN')),
	CONSTRAINT "inventory_movements_adjust_reason" CHECK("inventory_movements"."type" <> 'ADJUST' OR ("inventory_movements"."reason" IS NOT NULL AND length(trim("inventory_movements"."reason")) > 0)),
	CONSTRAINT "inventory_movements_inbound_direction" CHECK("inventory_movements"."type" NOT IN ('INITIAL', 'IN') OR "inventory_movements"."direction" = 1)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `inventory_movements_reverses_movement_id_unique` ON `inventory_movements` (`reverses_movement_id`);--> statement-breakpoint
CREATE INDEX `inventory_movements_sale_idx` ON `inventory_movements` (`sale_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `inventory_movements_supply_seq_unique` ON `inventory_movements` (`supply_id`,`supply_seq`);--> statement-breakpoint
CREATE TABLE `supplies` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name` text NOT NULL,
	`unit` text NOT NULL,
	`stock_qty` integer DEFAULT 0 NOT NULL,
	`min_stock` integer DEFAULT 0 NOT NULL,
	`last_movement_seq` integer DEFAULT 0 NOT NULL,
	`active` integer DEFAULT true NOT NULL,
	`created_at` integer DEFAULT (CAST(unixepoch('subsec') * 1000 AS INTEGER)) NOT NULL,
	`updated_at` integer DEFAULT (CAST(unixepoch('subsec') * 1000 AS INTEGER)) NOT NULL,
	CONSTRAINT "supplies_name_not_blank" CHECK(length(trim("supplies"."name")) > 0),
	CONSTRAINT "supplies_unit_check" CHECK("supplies"."unit" IN ('g', 'ml', 'unit')),
	CONSTRAINT "supplies_stock_non_negative" CHECK("supplies"."stock_qty" >= 0),
	CONSTRAINT "supplies_min_stock_non_negative" CHECK("supplies"."min_stock" >= 0),
	CONSTRAINT "supplies_last_movement_seq_non_negative" CHECK("supplies"."last_movement_seq" >= 0),
	CONSTRAINT "supplies_active_bool" CHECK("supplies"."active" IN (0, 1))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `supplies_name_unique` ON `supplies` (`name`);--> statement-breakpoint
CREATE TABLE `recipe_items` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`product_id` integer NOT NULL,
	`supply_id` integer NOT NULL,
	`quantity` integer NOT NULL,
	FOREIGN KEY (`product_id`) REFERENCES `products`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`supply_id`) REFERENCES `supplies`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "recipe_items_quantity_positive" CHECK("recipe_items"."quantity" > 0)
);
--> statement-breakpoint
CREATE INDEX `recipe_items_supply_idx` ON `recipe_items` (`supply_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `recipe_items_product_supply_unique` ON `recipe_items` (`product_id`,`supply_id`);