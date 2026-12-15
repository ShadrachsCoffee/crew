CREATE TABLE `transfer_items` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`transfer_id` integer NOT NULL,
	`product_id` integer NOT NULL,
	`quantity` integer NOT NULL,
	`received_quantity` integer,
	`name` text NOT NULL,
	`unit` text NOT NULL,
	`category` text,
	`cost_cents` integer,
	FOREIGN KEY (`transfer_id`) REFERENCES `transfers`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`product_id`) REFERENCES `products`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `transfer_items_transfer_idx` ON `transfer_items` (`transfer_id`);--> statement-breakpoint
CREATE TABLE `transfers` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`from_store_id` integer NOT NULL,
	`to_store_id` integer NOT NULL,
	`status` text DEFAULT 'sent' NOT NULL,
	`transfer_date` text NOT NULL,
	`note` text,
	`created_by` integer NOT NULL,
	`created_at` integer NOT NULL,
	`answered_by` integer,
	`answered_at` integer,
	`mismatch_note` text,
	`resolved_by` integer,
	`resolved_at` integer,
	`resolve_note` text,
	`cancelled_at` integer,
	`priced_at` integer,
	`priced_by` integer,
	FOREIGN KEY (`from_store_id`) REFERENCES `stores`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`to_store_id`) REFERENCES `stores`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`answered_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`resolved_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`priced_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `transfers_from_idx` ON `transfers` (`from_store_id`,`status`);--> statement-breakpoint
CREATE INDEX `transfers_to_idx` ON `transfers` (`to_store_id`,`status`);