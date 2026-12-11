CREATE TABLE `amcs` (
	`_id` text PRIMARY KEY NOT NULL,
	`amcNo` text NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`client` text NOT NULL,
	`owner` text,
	`title` text NOT NULL,
	`projects` text NOT NULL,
	`validUntil` text,
	`systems` text NOT NULL,
	`lines` text NOT NULL,
	`support` text NOT NULL,
	`startDate` text NOT NULL,
	`endDate` text NOT NULL,
	`termMonths` integer DEFAULT 12 NOT NULL,
	`billingFrequency` text DEFAULT 'quarterly' NOT NULL,
	`discountPercent` real DEFAULT 0 NOT NULL,
	`contingencyPercent` real DEFAULT 0 NOT NULL,
	`taxes` text NOT NULL,
	`fxRate` real DEFAULT 0 NOT NULL,
	`escalationPercent` real DEFAULT 0 NOT NULL,
	`noticeDays` integer DEFAULT 30 NOT NULL,
	`paymentTermDays` integer DEFAULT 15 NOT NULL,
	`vendorPriceChange` text DEFAULT 'pass_on' NOT NULL,
	`documents` text NOT NULL,
	`recurringFee` real DEFAULT 0 NOT NULL,
	`oneTimeFee` real DEFAULT 0 NOT NULL,
	`contingency` real DEFAULT 0 NOT NULL,
	`discount` real DEFAULT 0 NOT NULL,
	`net` real DEFAULT 0 NOT NULL,
	`taxTotal` real DEFAULT 0 NOT NULL,
	`total` real DEFAULT 0 NOT NULL,
	`costTotal` real DEFAULT 0 NOT NULL,
	`margin` real DEFAULT 0 NOT NULL,
	`marginPercent` real DEFAULT 0 NOT NULL,
	`instalments` text NOT NULL,
	`status` text DEFAULT 'draft' NOT NULL,
	`marginApprovedBy` text,
	`marginApprovedByName` text,
	`marginApprovedAt` integer,
	`sentAt` integer,
	`decidedAt` integer,
	`decisionNote` text,
	`acceptance` text,
	`contract` text,
	`attachments` text NOT NULL,
	`revisions` text NOT NULL,
	`history` text NOT NULL,
	`createdBy` text,
	`createdAt` integer NOT NULL,
	`updatedAt` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `amcs_amc_no` ON `amcs` (`amcNo`);--> statement-breakpoint
CREATE INDEX `amcs_client` ON `amcs` (`client`);--> statement-breakpoint
CREATE INDEX `amcs_status` ON `amcs` (`status`);--> statement-breakpoint
CREATE TABLE `amc_catalog_items` (
	`_id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`description` text,
	`category` text NOT NULL,
	`frequency` text DEFAULT 'monthly' NOT NULL,
	`unit` text DEFAULT 'unit' NOT NULL,
	`cost` real DEFAULT 0 NOT NULL,
	`costCurrency` text DEFAULT 'INR' NOT NULL,
	`markupPercent` real DEFAULT 0 NOT NULL,
	`sellPrice` real,
	`charging` text DEFAULT 'included' NOT NULL,
	`sac` text,
	`level` text DEFAULT 'optional' NOT NULL,
	`quantityQuestion` text,
	`noteQuestion` text,
	`active` integer DEFAULT true NOT NULL,
	`createdBy` text,
	`createdAt` integer NOT NULL,
	`updatedAt` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `amc_catalog_items_category` ON `amc_catalog_items` (`category`);--> statement-breakpoint
CREATE TABLE `amc_documents` (
	`_id` text PRIMARY KEY NOT NULL,
	`amc` text NOT NULL,
	`amcVersion` integer NOT NULL,
	`template` text,
	`templateVersion` integer DEFAULT 0 NOT NULL,
	`title` text NOT NULL,
	`blocks` text NOT NULL,
	`createdAt` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `amc_documents_amc` ON `amc_documents` (`amc`,`amcVersion`);--> statement-breakpoint
CREATE TABLE `amc_packages` (
	`_id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`description` text,
	`items` text NOT NULL,
	`support` text NOT NULL,
	`active` integer DEFAULT true NOT NULL,
	`createdBy` text,
	`createdAt` integer NOT NULL,
	`updatedAt` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `doc_clauses` (
	`_id` text PRIMARY KEY NOT NULL,
	`key` text NOT NULL,
	`title` text NOT NULL,
	`body` text DEFAULT '' NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`active` integer DEFAULT true NOT NULL,
	`createdBy` text,
	`createdAt` integer NOT NULL,
	`updatedAt` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `doc_clauses_key` ON `doc_clauses` (`key`);--> statement-breakpoint
CREATE TABLE `doc_templates` (
	`_id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`appliesTo` text DEFAULT 'amc' NOT NULL,
	`body` text DEFAULT '' NOT NULL,
	`draft` text,
	`version` integer DEFAULT 0 NOT NULL,
	`defaultForAmc` integer DEFAULT false NOT NULL,
	`status` text DEFAULT 'active' NOT NULL,
	`history` text NOT NULL,
	`createdBy` text,
	`createdAt` integer NOT NULL,
	`updatedAt` integer NOT NULL
);
--> statement-breakpoint
-- New AMC permissions for roles saved before they existed (role defaults only apply to new roles).
UPDATE `roles` SET `permissions` = json_insert(`permissions`, '$[#]', 'amc.view') WHERE `key` IN ('management', 'finance', 'bd', 'pm') AND NOT EXISTS (SELECT 1 FROM json_each(`roles`.`permissions`) WHERE `value` = 'amc.view');
--> statement-breakpoint
UPDATE `roles` SET `permissions` = json_insert(`permissions`, '$[#]', 'amc.manage') WHERE `key` IN ('management', 'bd') AND NOT EXISTS (SELECT 1 FROM json_each(`roles`.`permissions`) WHERE `value` = 'amc.manage');
--> statement-breakpoint
UPDATE `roles` SET `permissions` = json_insert(`permissions`, '$[#]', 'amc.costs') WHERE `key` IN ('management', 'finance') AND NOT EXISTS (SELECT 1 FROM json_each(`roles`.`permissions`) WHERE `value` = 'amc.costs');
--> statement-breakpoint
UPDATE `roles` SET `permissions` = json_insert(`permissions`, '$[#]', 'amc.approve') WHERE `key` IN ('management') AND NOT EXISTS (SELECT 1 FROM json_each(`roles`.`permissions`) WHERE `value` = 'amc.approve');
--> statement-breakpoint
UPDATE `roles` SET `permissions` = json_insert(`permissions`, '$[#]', 'amc.catalog') WHERE `key` IN ('management', 'finance') AND NOT EXISTS (SELECT 1 FROM json_each(`roles`.`permissions`) WHERE `value` = 'amc.catalog');
--> statement-breakpoint
UPDATE `roles` SET `permissions` = json_insert(`permissions`, '$[#]', 'documents.templates') WHERE `key` IN ('management') AND NOT EXISTS (SELECT 1 FROM json_each(`roles`.`permissions`) WHERE `value` = 'documents.templates');
