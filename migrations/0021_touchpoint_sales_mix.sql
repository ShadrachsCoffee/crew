CREATE TABLE `station_timing` (
	`store_id` integer NOT NULL,
	`step` text NOT NULL,
	`seconds` integer NOT NULL,
	PRIMARY KEY(`store_id`, `step`),
	FOREIGN KEY (`store_id`) REFERENCES `stores`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `store_capacity` (
	`store_id` integer PRIMARY KEY NOT NULL,
	`minutes_per_hour` integer NOT NULL,
	FOREIGN KEY (`store_id`) REFERENCES `stores`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `touchpoint_drink_mix` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`store_id` integer NOT NULL,
	`import_id` integer NOT NULL,
	`from_date` text NOT NULL,
	`to_date` text NOT NULL,
	`hour_from` integer,
	`hour_to` integer,
	`hot_bar` integer NOT NULL,
	`middle` integer NOT NULL,
	`both` integer NOT NULL,
	`total` integer NOT NULL,
	`detail` text NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`store_id`) REFERENCES `stores`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`import_id`) REFERENCES `touchpoint_imports`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `touchpoint_drink_mix_store` ON `touchpoint_drink_mix` (`store_id`,`from_date`);--> statement-breakpoint
CREATE TABLE `touchpoint_hourly_sales` (
	`store_id` integer NOT NULL,
	`business_date` text NOT NULL,
	`hour` integer NOT NULL,
	`sales_cents` integer NOT NULL,
	`import_id` integer NOT NULL,
	PRIMARY KEY(`store_id`, `business_date`, `hour`),
	FOREIGN KEY (`store_id`) REFERENCES `stores`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`import_id`) REFERENCES `touchpoint_imports`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
ALTER TABLE `touchpoint_imports` ADD `rows` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `touchpoint_imports` ADD `file_name` text;--> statement-breakpoint
ALTER TABLE `touchpoint_imports` ADD `hour_from` integer;--> statement-breakpoint
ALTER TABLE `touchpoint_imports` ADD `hour_to` integer;