ALTER TABLE `orders` ADD `changed_at` integer;--> statement-breakpoint
ALTER TABLE `orders` ADD `changed_by` integer REFERENCES users(id);--> statement-breakpoint
ALTER TABLE `orders` ADD `warehouse_changed_at` integer;--> statement-breakpoint
ALTER TABLE `orders` ADD `warehouse_changed_by` integer REFERENCES users(id);--> statement-breakpoint
ALTER TABLE `orders` ADD `warehouse_changes` text;