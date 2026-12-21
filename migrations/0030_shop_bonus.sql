CREATE TABLE `shop_bonus_grades` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`store_id` integer NOT NULL,
	`month` text NOT NULL,
	`category` text NOT NULL,
	`grade` integer NOT NULL,
	`note` text NOT NULL,
	`set_by` integer NOT NULL,
	`set_at` integer NOT NULL,
	FOREIGN KEY (`store_id`) REFERENCES `stores`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`set_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `shop_bonus_grades_unique` ON `shop_bonus_grades` (`store_id`,`month`,`category`);--> statement-breakpoint
CREATE TABLE `shop_fines` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`store_id` integer NOT NULL,
	`date` text NOT NULL,
	`kind` text NOT NULL,
	`note` text NOT NULL,
	`due_date` text,
	`outcome` text,
	`outcome_note` text,
	`outcome_by` integer,
	`outcome_at` integer,
	`created_by` integer NOT NULL,
	`created_at` integer NOT NULL,
	`removed_at` integer,
	`removed_by` integer,
	`removed_reason` text,
	FOREIGN KEY (`store_id`) REFERENCES `stores`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`outcome_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`removed_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `shop_fines_store_date` ON `shop_fines` (`store_id`,`date`);