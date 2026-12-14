ALTER TABLE `shop_info` ADD `daily_product_id` integer REFERENCES products(id);--> statement-breakpoint
ALTER TABLE `shop_info` ADD `daily_note` text;