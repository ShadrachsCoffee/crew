CREATE TABLE `shift_requests` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`store_id` integer NOT NULL,
	`kind` text NOT NULL,
	`shift_id` integer NOT NULL,
	`from_user_id` integer NOT NULL,
	`target_shift_id` integer,
	`to_user_id` integer,
	`status` text NOT NULL,
	`note` text,
	`starts_at` integer NOT NULL,
	`claimed_at` integer,
	`decided_by` integer,
	`decided_at` integer,
	`decision_note` text,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`store_id`) REFERENCES `stores`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`from_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`to_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`decided_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `shift_requests_store_status_idx` ON `shift_requests` (`store_id`,`status`);--> statement-breakpoint
CREATE INDEX `shift_requests_shift_idx` ON `shift_requests` (`shift_id`);