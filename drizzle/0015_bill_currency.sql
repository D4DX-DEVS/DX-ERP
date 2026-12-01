ALTER TABLE `bills` ADD `currency` text DEFAULT 'INR' NOT NULL;--> statement-breakpoint
ALTER TABLE `bills` ADD `rate` real;--> statement-breakpoint
ALTER TABLE `bills` ADD `amountInr` real DEFAULT 0 NOT NULL;--> statement-breakpoint
-- Bills saved before currencies existed are rupee bills.
UPDATE `bills` SET `amountInr` = `amount` WHERE `currency` = 'INR';