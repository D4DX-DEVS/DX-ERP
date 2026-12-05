ALTER TABLE `users` ADD `workType` text DEFAULT 'permanent' NOT NULL;--> statement-breakpoint
ALTER TABLE `payslips` ADD `override` text;--> statement-breakpoint
-- Work type from the old person type / employment type (interns and trainees keep their person type; employees on a
-- contract or consultancy keep it as their work type, everyone else is permanent).
UPDATE `users` SET `workType` = CASE WHEN `personType` = 'intern' THEN 'intern' WHEN `personType` = 'trainee' THEN 'trainee' WHEN `employmentType` = 'contract' THEN 'contract' WHEN `employmentType` = 'consultant' THEN 'consultant' ELSE 'permanent' END;--> statement-breakpoint
-- `employmentType` now holds only the time type.
UPDATE `users` SET `employmentType` = CASE WHEN `employmentType` = 'part_time' THEN 'part_time' ELSE 'full_time' END;--> statement-breakpoint
-- Employee codes: EMP-0001 → D4DX-EMP-<joining year>-0001 (the serial is kept; no joining date → the year the record was created).
UPDATE `users` SET `employeeId` = 'D4DX-' || substr(`employeeId`, 1, 3) || '-' || coalesce(substr(`joiningDate`, 1, 4), strftime('%Y', `createdAt` / 1000, 'unixepoch', '+330 minutes')) || '-' || substr(`employeeId`, 5) WHERE `personType` <> 'admin' AND `employeeId` GLOB '[A-Z][A-Z][A-Z]-[0-9]*';--> statement-breakpoint
-- Pay kind on the salary record: existing salary structures are salaries; a monthly stipend moves onto the same record.
UPDATE `users` SET `salary` = json_set(`salary`, '$.kind', 'salary') WHERE `salary` IS NOT NULL AND json_extract(`salary`, '$.kind') IS NULL AND coalesce(json_extract(`salary`, '$.basic'), 0) > 0;--> statement-breakpoint
UPDATE `users` SET `salary` = json_object('kind', 'stipend', 'basic', json_extract(`internship`, '$.stipend.amount'), 'allowances', json('[]'), 'deductions', json('[]'), 'effectiveFrom', coalesce(json_extract(`internship`, '$.startDate'), `joiningDate`)) WHERE `personType` IN ('intern', 'trainee') AND json_extract(`internship`, '$.stipend.eligible') = 1 AND coalesce(json_extract(`internship`, '$.stipend.amount'), 0) > 0 AND coalesce(json_extract(`internship`, '$.stipend.period'), 'monthly') = 'monthly' AND coalesce(json_extract(`salary`, '$.basic'), 0) = 0;--> statement-breakpoint
-- Interns who left on or after the end of their internship completed it rather than resigned.
UPDATE `users` SET `status` = 'internship_completed', `internship` = json_set(`internship`, '$.status', 'completed') WHERE `personType` = 'intern' AND `status` = 'resigned' AND json_extract(`exit`, '$.stage') = 'completed' AND json_extract(`internship`, '$.endDate') IS NOT NULL AND json_extract(`exit`, '$.lastWorkingDay') >= json_extract(`internship`, '$.endDate');
