CREATE TABLE `daily_verses` (
	`date` text PRIMARY KEY NOT NULL,
	`reference` text NOT NULL,
	`text` text NOT NULL,
	`updated_by` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`updated_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
ALTER TABLE `users` ADD `hide_verse` integer DEFAULT false NOT NULL;