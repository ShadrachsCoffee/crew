CREATE TABLE `touchpoint_cashier_days` (
	`store_id` integer NOT NULL,
	`date` text NOT NULL,
	`employee_id` text NOT NULL,
	`user_id` integer,
	`orders` integer NOT NULL,
	`sales_cents` integer NOT NULL,
	`items` integer NOT NULL,
	`drinks` integer NOT NULL,
	`addon_drinks` integer NOT NULL,
	`food_orders` integer NOT NULL,
	`ring_orders` integer NOT NULL,
	`ring_secs` integer NOT NULL,
	PRIMARY KEY(`store_id`, `date`, `employee_id`),
	FOREIGN KEY (`store_id`) REFERENCES `stores`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `touchpoint_cashier_days_user` ON `touchpoint_cashier_days` (`user_id`,`date`);--> statement-breakpoint
ALTER TABLE `touchpoint_feed_days` ADD `cashiers_hash` text;