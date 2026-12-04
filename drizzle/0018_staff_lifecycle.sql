CREATE TABLE `certificate_requests` (
	`_id` text PRIMARY KEY NOT NULL,
	`user` text NOT NULL,
	`kind` text DEFAULT 'experience' NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`note` text,
	`recordedBy` text,
	`recordedByName` text,
	`decidedBy` text,
	`decidedByName` text,
	`decidedAt` integer,
	`decisionNote` text,
	`createdAt` integer NOT NULL,
	`updatedAt` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `certificate_requests_user` ON `certificate_requests` (`user`);--> statement-breakpoint
CREATE INDEX `certificate_requests_status` ON `certificate_requests` (`status`);--> statement-breakpoint
CREATE TABLE `resignations` (
	`_id` text PRIMARY KEY NOT NULL,
	`user` text NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`reason` text NOT NULL,
	`submittedOn` text NOT NULL,
	`preferredLastDay` text,
	`noticeDays` integer,
	`lastWorkingDay` text,
	`recordedBy` text,
	`recordedByName` text,
	`decidedBy` text,
	`decidedByName` text,
	`decidedAt` integer,
	`decisionNote` text,
	`createdAt` integer NOT NULL,
	`updatedAt` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `resignations_user` ON `resignations` (`user`);--> statement-breakpoint
CREATE INDEX `resignations_status` ON `resignations` (`status`);--> statement-breakpoint
ALTER TABLE `users` ADD `contractTerms` text;--> statement-breakpoint
ALTER TABLE `users` ADD `lastAppraisalDate` text;--> statement-breakpoint
ALTER TABLE `users` ADD `appraisalDate` text;--> statement-breakpoint
ALTER TABLE `users` ADD `policy` text;--> statement-breakpoint
CREATE INDEX `users_appraisal_date` ON `users` (`appraisalDate`);--> statement-breakpoint
-- Staff who left before last working days were stored on the exit record: take the date of their "exit" history event.
UPDATE `users` SET `exit` = json_set(`exit`, '$.lastWorkingDay', (SELECT json_extract(value, '$.date') FROM json_each(`users`.`history`) WHERE json_extract(value, '$.type') = 'exit' ORDER BY json_extract(value, '$.date') DESC LIMIT 1)) WHERE json_extract(`exit`, '$.lastWorkingDay') IS NULL AND EXISTS (SELECT 1 FROM json_each(`users`.`history`) WHERE json_extract(value, '$.type') = 'exit');--> statement-breakpoint
UPDATE `users` SET `exit` = json_set(`exit`, '$.stage', 'completed') WHERE `status` IN ('resigned', 'terminated') AND json_extract(`exit`, '$.stage') = 'none' AND json_extract(`exit`, '$.lastWorkingDay') IS NOT NULL;
