CREATE TABLE `sales_hours` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`store_id` integer NOT NULL,
	`date` text NOT NULL,
	`hour` integer NOT NULL,
	`net_cents` integer NOT NULL,
	`source` text NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`store_id`) REFERENCES `stores`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `sales_hours_store_date_hour` ON `sales_hours` (`store_id`,`date`,`hour`);