-- Custom SQL migration: historical tables are never physically deleted (T1).
-- inventory_movements is additionally append-only: no UPDATE either (D-012).
-- Each trigger is one statement between breakpoints so the Drizzle migrator runs it whole.
CREATE TRIGGER `sales_no_delete` BEFORE DELETE ON `sales`
BEGIN
	SELECT RAISE(ABORT, 'sales: physical DELETE is not allowed (T1)');
END;
--> statement-breakpoint
CREATE TRIGGER `sale_items_no_delete` BEFORE DELETE ON `sale_items`
BEGIN
	SELECT RAISE(ABORT, 'sale_items: physical DELETE is not allowed (T1)');
END;
--> statement-breakpoint
CREATE TRIGGER `invoices_no_delete` BEFORE DELETE ON `invoices`
BEGIN
	SELECT RAISE(ABORT, 'invoices: physical DELETE is not allowed (T1)');
END;
--> statement-breakpoint
CREATE TRIGGER `payment_attempts_no_delete` BEFORE DELETE ON `payment_attempts`
BEGIN
	SELECT RAISE(ABORT, 'payment_attempts: physical DELETE is not allowed (T1)');
END;
--> statement-breakpoint
CREATE TRIGGER `checkout_operations_no_delete` BEFORE DELETE ON `checkout_operations`
BEGIN
	SELECT RAISE(ABORT, 'checkout_operations: physical DELETE is not allowed (T1)');
END;
--> statement-breakpoint
CREATE TRIGGER `inventory_movements_no_delete` BEFORE DELETE ON `inventory_movements`
BEGIN
	SELECT RAISE(ABORT, 'inventory_movements: physical DELETE is not allowed (T1)');
END;
--> statement-breakpoint
CREATE TRIGGER `inventory_movements_no_update` BEFORE UPDATE ON `inventory_movements`
BEGIN
	SELECT RAISE(ABORT, 'inventory_movements is append-only: UPDATE is not allowed');
END;
