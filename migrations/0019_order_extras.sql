CREATE TABLE `delivery_changes` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`from_date` text,
	`to_date` text,
	`note` text,
	`created_by` integer NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `delivery_changes_from` ON `delivery_changes` (`from_date`);--> statement-breakpoint
CREATE INDEX `delivery_changes_to` ON `delivery_changes` (`to_date`);--> statement-breakpoint
ALTER TABLE `orders` ADD `email_error` text;--> statement-breakpoint
ALTER TABLE `orders` ADD `email_sent_at` integer;--> statement-breakpoint
ALTER TABLE `stores` ADD `email` text;--> statement-breakpoint
ALTER TABLE `users` ADD `can_order` integer;