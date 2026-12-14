-- D-047, additive only. Hand-written: drizzle-kit rebuilds the whole table for a new CHECK, which would drop
-- the sales triggers of 0001 and copy every row. SQLite accepts a column-level CHECK in ADD COLUMN, so the
-- column and its constraint arrive in one statement. DEFAULT 'DELIVERED' keeps existing sales off the kitchen screen.
ALTER TABLE `sales` ADD `kitchen_status` text DEFAULT 'DELIVERED' NOT NULL CONSTRAINT "sales_kitchen_status_check" CHECK(`kitchen_status` IN ('PREPARING', 'READY', 'DELIVERED'));
