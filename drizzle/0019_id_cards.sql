CREATE TABLE `id_cards` (
	`_id` text PRIMARY KEY NOT NULL,
	`user` text NOT NULL,
	`token` text NOT NULL,
	`status` text DEFAULT 'active' NOT NULL,
	`name` text NOT NULL,
	`designation` text,
	`email` text,
	`phone` text,
	`location` text,
	`bloodGroup` text,
	`photo` text,
	`issuedAt` integer NOT NULL,
	`issuedBy` text,
	`revokedAt` integer,
	`revokedBy` text,
	`createdAt` integer NOT NULL,
	`updatedAt` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `id_cards_user` ON `id_cards` (`user`);--> statement-breakpoint
CREATE UNIQUE INDEX `id_cards_token` ON `id_cards` (`token`);--> statement-breakpoint
CREATE INDEX `id_cards_status` ON `id_cards` (`status`);