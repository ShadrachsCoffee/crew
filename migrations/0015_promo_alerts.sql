ALTER TABLE `store_alerts` ADD `promo_id` integer;--> statement-breakpoint
CREATE INDEX `store_alerts_promo` ON `store_alerts` (`promo_id`);