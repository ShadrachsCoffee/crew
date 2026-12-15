ALTER TABLE `order_items` ADD `shipped_quantity` integer;--> statement-breakpoint
ALTER TABLE `orders` ADD `changed_at` integer;--> statement-breakpoint
ALTER TABLE `orders` ADD `changed_by` integer REFERENCES users(id);