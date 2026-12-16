CREATE TABLE `touchpoint_feed_days` (
	`store_id` integer NOT NULL,
	`date` text NOT NULL,
	`timecards_hash` text,
	`sales_hash` text,
	`sales_complete` integer DEFAULT false NOT NULL,
	`timecards` integer DEFAULT 0 NOT NULL,
	`sales_cents` integer DEFAULT 0 NOT NULL,
	`drinks` integer DEFAULT 0 NOT NULL,
	`synced_at` integer NOT NULL,
	PRIMARY KEY(`store_id`, `date`),
	FOREIGN KEY (`store_id`) REFERENCES `stores`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `touchpoint_feed_state` (
	`store_id` integer PRIMARY KEY NOT NULL,
	`last_run_at` integer NOT NULL,
	`last_changed_at` integer,
	`last_error` text,
	`source_synced_at` integer,
	`source_full_day` text,
	FOREIGN KEY (`store_id`) REFERENCES `stores`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
ALTER TABLE `stores` ADD `touchpoint_service_id` text;--> statement-breakpoint
ALTER TABLE `users` ADD `touchpoint_employee_id` text;--> statement-breakpoint
-- Nettleton Ave is Touchpoint service sc003 (Robby, Dec 16, 2026). Other shops are set on the Touchpoint data page.
UPDATE `stores` SET `touchpoint_service_id` = 'sc003' WHERE `name` = 'Nettleton Ave' AND `kind` = 'store';
