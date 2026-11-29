CREATE TABLE `reminder_imports` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	`household_id` text NOT NULL,
	`fingerprint` text NOT NULL,
	`line_key` text,
	`imported_at` integer NOT NULL,
	`done_at` integer,
	FOREIGN KEY (`household_id`) REFERENCES `households`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `reminder_imports_uq` ON `reminder_imports` (`household_id`,`fingerprint`);