-- Employee code serials start at 050 and have 3 digits: D4DX-EMP-2026-0003 → D4DX-EMP-2026-052 (serial + 49).
-- The counters keep counting from 1; staffCode() in src/lib/counters.ts adds the same offset to new codes.
-- Each person keeps a history note of the change (SET expressions read the old employeeId).
UPDATE `users` SET
  `history` = json_insert(`history`, '$[#]', json_object(
    '_id', lower(hex(randomblob(12))),
    'type', 'note',
    'date', strftime('%Y-%m-%d', 'now', '+330 minutes'),
    'summary', 'Employee code changed to ' || substr(`employeeId`, 1, 14) || printf('%03d', CAST(substr(`employeeId`, 15) AS INTEGER) + 49),
    'from', `employeeId`,
    'to', substr(`employeeId`, 1, 14) || printf('%03d', CAST(substr(`employeeId`, 15) AS INTEGER) + 49),
    'note', 'Serials now start at 050',
    'confidential', json('false'),
    'byName', 'System',
    'at', strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
  )),
  `employeeId` = substr(`employeeId`, 1, 14) || printf('%03d', CAST(substr(`employeeId`, 15) AS INTEGER) + 49)
-- Only codes in the D4DX-XXX-YYYY-NNNN form (D1 caps GLOB patterns at 50 characters, so the parts are checked apart).
WHERE length(`employeeId`) = 18 AND substr(`employeeId`, 1, 5) = 'D4DX-' AND substr(`employeeId`, 9, 1) = '-' AND substr(`employeeId`, 14, 1) = '-'
  AND substr(`employeeId`, 10, 4) GLOB '[0-9][0-9][0-9][0-9]' AND substr(`employeeId`, 15) GLOB '[0-9][0-9][0-9][0-9]';--> statement-breakpoint
-- Unpaid payslips show the current code; paid ones keep the code they were paid under.
UPDATE `payslips` SET `snapshot` = json_set(`snapshot`, '$.employeeId', (SELECT `employeeId` FROM `users` WHERE `users`.`_id` = `payslips`.`user`))
WHERE `status` <> 'paid' AND EXISTS (SELECT 1 FROM `users` WHERE `users`.`_id` = `payslips`.`user`);
