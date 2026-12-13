ALTER TABLE `shop_info` ADD `featured_product_id` integer REFERENCES products(id);--> statement-breakpoint
-- Existing databases: name the seeded Copa Frisky on the hero, as a fresh seed does (D-035). No-op when it does not exist.
UPDATE `shop_info` SET `featured_product_id` = (SELECT `products`.`id` FROM `products` INNER JOIN `categories` ON `categories`.`id` = `products`.`category_id` WHERE `categories`.`slug` = 'copas' AND `products`.`name` = 'Copa Frisky') WHERE `featured_product_id` IS NULL;
