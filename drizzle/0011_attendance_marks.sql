CREATE TABLE `attendance_marks` (
	`_id` text PRIMARY KEY NOT NULL,
	`user` text NOT NULL,
	`date` text NOT NULL,
	`code` text NOT NULL,
	`note` text,
	`by` text,
	`byName` text,
	`createdAt` integer NOT NULL,
	`updatedAt` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `attendance_marks_user_date` ON `attendance_marks` (`user`,`date`);--> statement-breakpoint
CREATE INDEX `attendance_marks_date` ON `attendance_marks` (`date`);