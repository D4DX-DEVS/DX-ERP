import "server-only";

export * from "./_tables";

import { User } from "./user";
import { Education } from "./education";
import { BankAccount } from "./bank";
import { Department, Designation, Role, Holiday } from "./org";
import { Settings, Counter, AuditLog, StoredFile, Backup } from "./system";
import { Attendance, AttendanceCorrection, AttendanceKiosk, AttendanceMark } from "./attendance";
import { Movement } from "./movement";
import { LeaveType, LeaveBalance, LeaveRequest } from "./leave";
import { PayrollRun, Payslip, SalaryAdvance } from "./payroll";
import { Project, ProjectMessage } from "./project";
import { Task, TimesheetEntry, Issue, DailyUpdate } from "./work";
import { Client, Lead, Activity } from "./crm";
import { Proposal, Contract } from "./sales";
import { Invoice, Payment, Expense, Bill } from "./finance";
import { Asset, Notification, Announcement, LearningResource, Review } from "./ops";
import { ProjectVault, VaultItem, VaultEvent, Credential } from "./vault";
import { Resignation, CertificateRequest } from "./exit";
import { IdCard } from "./idcard";
import { AmcCatalogItem, AmcPackage, Amc, AmcDocument } from "./amc";
import { DocTemplate, DocClause } from "./documents";

/**
 * Business tables included in backups / restores. Sessions, login attempts, job locks and
 * the backup index itself are intentionally excluded.
 */
export const BACKUP_TABLES = {
  User,
  Education,
  BankAccount,
  Department,
  Designation,
  Role,
  Holiday,
  Settings,
  Counter,
  AuditLog,
  StoredFile,
  Attendance,
  AttendanceCorrection,
  AttendanceKiosk,
  AttendanceMark,
  Movement,
  LeaveType,
  LeaveBalance,
  LeaveRequest,
  PayrollRun,
  Payslip,
  SalaryAdvance,
  Project,
  ProjectMessage,
  Task,
  TimesheetEntry,
  Issue,
  DailyUpdate,
  Resignation,
  CertificateRequest,
  IdCard,
  Client,
  Lead,
  Activity,
  Proposal,
  Contract,
  Invoice,
  Payment,
  Expense,
  Bill,
  AmcCatalogItem,
  AmcPackage,
  Amc,
  AmcDocument,
  DocTemplate,
  DocClause,
  Asset,
  Notification,
  Announcement,
  LearningResource,
  Review,
  // Vault data is stored encrypted; restoring it needs the same VAULT_MASTER_KEY.
  ProjectVault,
  VaultItem,
  VaultEvent,
  Credential,
} as const;

export { Backup };
