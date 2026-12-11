/**
 * Shapes and factory defaults for everything the Super Admin can configure (FRS §21).
 * Shared by server and client. Stored in the singleton `Settings` document.
 */
import type { AmcBillingFrequency, AmcSupport } from "./models/amc";

export type Tone = "blue" | "green" | "amber" | "red" | "orange" | "gray" | "purple";

export interface StatusOption<C extends string = string> {
  key: string;
  label: string;
  tone: Tone;
  category: C;
}

export type ProjectStatusCategory = "enquiry" | "planning" | "active" | "hold" | "review" | "completed" | "cancelled";
export type TaskStatusCategory = "open" | "active" | "review" | "blocked" | "done" | "cancelled";
export type PipelineCategory = "open" | "won" | "lost";
export type EmploymentStatusCategory = "active" | "leave" | "notice" | "exited" | "inactive";

export interface MovementCategory {
  key: string;
  label: string;
  official: boolean;
  requiresApproval: boolean;
  active: boolean;
}

/**
 * How a day marked with an attendance code counts (summary and payroll): present, paid leave, a paid day off that is
 * not a working day, loss of pay — full or half day (the other half of a half-day code counts as present).
 */
export const ATTENDANCE_CODE_KINDS = ["present", "leave", "half_leave", "unpaid", "half_unpaid", "off"] as const;
export type AttendanceCodeKind = (typeof ATTENDANCE_CODE_KINDS)[number];

/** A muster-roll code (P, WO, CL, LOP …) the admin marks days with. */
export interface AttendanceCode {
  /** Stable id, generated once: marks store it, so the short code and name can be edited safely. */
  key: string;
  /** Short code shown in the muster roll, e.g. "HLOP". */
  code: string;
  label: string;
  /** Cell background, "#rrggbb". */
  color: string;
  kind: AttendanceCodeKind;
  /** Approved leave of this leave-type code fills days with this code (full-day kinds for full days, half-day kinds for half days). */
  leaveType?: string;
  active: boolean;
}

/** Code keys used to fill days nobody marked, from check-ins, leave, holidays and weekly offs. */
export interface AttendanceAutoCodes {
  present: string;
  /** Worked under full-day hours, or half-day leave without a check-in. */
  halfDay: string;
  absent: string;
  weeklyOff: string;
  holiday: string;
  /** Paid leave whose leave type no code is linked to (full day / half day). */
  leave: string;
  halfLeave: string;
}

export interface DocumentCategory {
  key: string;
  label: string;
  required: boolean;
  appliesTo: string[];
  hasExpiry: boolean;
  confidential: boolean;
}

export interface PayrollComponent {
  key: string;
  name: string;
  type: "earning" | "deduction";
  calc: "fixed" | "percent_basic";
  value: number;
  /** Optional monthly cap for percentage components (e.g. PF on a wage ceiling). */
  cap?: number;
  appliesTo: string[];
  active: boolean;
}

/** One tax that can be ticked on an invoice line, e.g. CGST 9%, SGST 9% or IGST 18% ("No tax" is always offered). */
export interface TaxRate {
  name: string;
  rate: number;
}

export const taxLabel = (t: TaxRate) => `${t.name} ${t.rate}%`;

/** "IGST 18%" → "IGST": the tax type of a name saved with its rate. */
export const taxType = (name: string) => name.replace(/\s*@?\s*\d+(\.\d+)?\s*%$/, "").trim() || name;

/**
 * Taxes as stored before they were ticked separately were whole options: "No tax", "CGST 9% + SGST 9%"
 * (rate 18, `split`) and "IGST 18%". Those become CGST 9% + SGST 9% and IGST 18%; zero rates are dropped.
 */
export function normalizeTaxes(taxes: (TaxRate & { split?: boolean })[]): TaxRate[] {
  const out: TaxRate[] = [];
  const add = (name: string, rate: number) => {
    if (rate > 0 && !out.some((t) => t.name === name && t.rate === rate)) out.push({ name, rate });
  };
  for (const t of taxes) {
    if (t.split) {
      add("CGST", t.rate / 2);
      add("SGST", t.rate / 2);
    } else add(taxType(t.name), t.rate);
  }
  return out;
}

/** Single-rate choices for proposals (one rate per line): no tax, CGST + SGST together, then the other taxes. */
export function proposalTaxOptions(taxes: TaxRate[]): TaxRate[] {
  const cgst = taxes.find((t) => t.name.toUpperCase() === "CGST");
  const sgst = taxes.find((t) => t.name.toUpperCase() === "SGST");
  const pair = cgst && sgst ? [{ name: `${taxLabel(cgst)} + ${taxLabel(sgst)}`, rate: cgst.rate + sgst.rate }] : [];
  return [{ name: "No tax", rate: 0 }, ...pair, ...taxes.filter((t) => t !== cgst && t !== sgst).map((t) => ({ name: taxLabel(t), rate: t.rate }))];
}

/** Account printed on tax invoices (Configuration → GST & bank details). */
export interface BankDetails {
  accountName: string;
  bankName: string;
  branch: string;
  accountNumber: string;
  ifsc: string;
  upiId: string;
}

export interface PaymentTerm {
  label: string;
  days: number;
}

/** An image in the public file bucket: `url` to show it, `key` to read it from storage (PDFs embed it). */
export interface CompanyImage {
  url: string;
  key: string;
}

/** AMC defaults (Settings → AMC defaults): prices and terms a new AMC starts from, and the support option lists. */
export interface AmcSettings {
  /** Cost catalog categories. */
  categories: string[];
  markupPercent: number;
  contingencyPercent: number;
  /** AMCs below this margin need `amc.approve` before they are sent. */
  minMarginPercent: number;
  termMonths: number;
  billingFrequency: AmcBillingFrequency;
  paymentTermDays: number;
  escalationPercent: number;
  noticeDays: number;
  renewalReminderDays: number;
  /** Draft instalment invoices are created this many days before the instalment is due. */
  invoiceLeadDays: number;
  /** Days a sent AMC quotation stays valid. */
  validityDays: number;
  channelOptions: string[];
  serviceOptions: string[];
  maintenanceOptions: string[];
  exclusionOptions: string[];
  /** Support coverage of a new AMC (lists are selections from the options above). */
  support: AmcSupport;
}

export interface AppSettings {
  company: {
    name: string;
    legalName: string;
    logo?: string;
    /** Company seal (receipts only) and authorised signature (issued invoices and receipts). */
    seal?: CompanyImage;
    signature?: CompanyImage;
    address: string;
    email: string;
    phone: string;
    website: string;
    gstin: string;
    pan: string;
  };
  /**
   * Company details on staff ID cards. Front band: address and website (blank = the company address / website above);
   * the website is also what the QR code on the back opens. Back, under the QR code: email and phone (blank = not printed).
   */
  idCard: {
    address: string;
    website: string;
    email: string;
    phone: string;
  };
  attendance: {
    workingDays: number[];
    /** Saturdays of the month that are off even though Saturday is a working day (1 = first … 5 = fifth), e.g. [2, 4]. */
    saturdaysOff: number[];
    officeStart: string;
    officeEnd: string;
    graceMinutes: number;
    earlyLeaveGraceMinutes: number;
    fullDayMinutes: number;
    halfDayMinutes: number;
    missingCheckoutAfter: string;
    officialMovementCountsAsWork: boolean;
    personalMovementDeducted: boolean;
    allowSelfCheckIn: boolean;
    /** Self check-in / check-out only by scanning the rotating QR on an office screen (Settings → Attendance). */
    qrCheckIn: boolean;
    /**
     * First day attendance is recorded in the ERP ("yyyy-MM-dd", empty = always). Working days before it
     * with no attendance record are not treated as absent (e.g. the month the system goes live).
     */
    trackingStartDate: string;
  };
  attendanceCodes: {
    codes: AttendanceCode[];
    auto: AttendanceAutoCodes;
  };
  movement: {
    categories: MovementCategory[];
    overdueGraceMinutes: number;
    requireExpectedReturn: boolean;
    alternativeEntryMaxDays: number;
  };
  leave: {
    yearStartMonth: number;
    allowNegativeBalance: boolean;
    countWeekendsInLeave: boolean;
    /** Days after working on a weekend / holiday within which a comp-off may be claimed. */
    compOffClaimDays: number;
  };
  payroll: {
    components: PayrollComponent[];
    payDay: number;
    lopBasis: "working_days" | "calendar_days";
  };
  projectStatuses: StatusOption<ProjectStatusCategory>[];
  taskStatuses: StatusOption<TaskStatusCategory>[];
  pipelineStages: (StatusOption<PipelineCategory> & { probability: number })[];
  employmentStatuses: StatusOption<EmploymentStatusCategory>[];
  documentCategories: DocumentCategory[];
  expenseCategories: string[];
  assetCategories: string[];
  /** Categories for assets bought for the office itself (never issued to people). */
  companyAssetCategories: string[];
  leadSources: string[];
  numbering: {
    proposalPrefix: string;
    certificatePrefix: string;
  };
  taxes: TaxRate[];
  paymentTerms: PaymentTerm[];
  bank: BankDetails;
  documents: {
    invoiceNotes: string;
    invoiceTerms: string;
    proposalTerms: string;
    payslipFooter: string;
    certificateText: string;
    /** Free-text payment details printed under the bank account (e.g. cheque instructions). */
    bankDetails: string;
  };
  amc: AmcSettings;
  notifications: {
    inApp: boolean;
    email: boolean;
    events: Record<string, boolean>;
    reminderDaysBefore: number;
  };
  data: {
    auditRetentionDays: number;
    notificationRetentionDays: number;
    backupRetentionCount: number;
    autoBackup: boolean;
  };
  security: {
    sessionHours: number;
    rememberDays: number;
  };
}

export const NOTIFICATION_EVENTS: { key: string; label: string }[] = [
  { key: "task", label: "Task assignments, deadlines and reviews" },
  { key: "leave", label: "Leave requests and decisions" },
  { key: "attendance", label: "Attendance irregularities and corrections" },
  { key: "movement", label: "Movement submissions, approvals, overdue and missing In-Time" },
  { key: "timesheet", label: "Timesheet submission and approval" },
  { key: "project", label: "Project milestone reminders" },
  { key: "crm", label: "Client follow-ups" },
  { key: "contract", label: "Proposal and contract expiry" },
  { key: "invoice", label: "Invoice due dates and overdue payments" },
  { key: "amc", label: "AMC acceptance, activation and instalment invoices" },
  { key: "payroll", label: "Payroll approvals and payslips" },
  { key: "document", label: "Employee and intern document expiry" },
  { key: "internship", label: "Internship reviews and completion deadlines" },
  { key: "expense", label: "Expense approvals and reimbursements" },
  { key: "asset", label: "Asset warranty and maintenance" },
  { key: "qa", label: "QA issue assignment and status" },
  { key: "announcement", label: "Announcements" },
  { key: "system", label: "System and security" },
];

const AMC_CHANNELS = ["Email", "Phone", "WhatsApp", "Support portal"];
const AMC_SERVICES = [
  "Bug fixes",
  "Security patches",
  "Framework, operating system and dependency updates",
  "SSL certificate and domain renewals",
  "Backups with periodic restore tests",
  "Uptime and performance monitoring",
  "Minor content or configuration changes (up to 2 hours each)",
  "Mobile app updates for new OS versions and store policies",
  "Monthly service report",
];
const AMC_MAINTENANCE = ["Monthly health check", "Quarterly security review", "Quarterly backup restore test"];
const AMC_EXCLUSIONS = [
  "New features and modules",
  "Redesigns",
  "Data entry",
  "Issues caused by client or third-party changes",
  "Hardware and on-site infrastructure",
  "Outages of third-party services",
];

export const DEFAULT_SETTINGS: AppSettings = {
  company: {
    name: "D4DX Innovations LLP",
    legalName: "D4DX Innovations LLP",
    logo: "/brand/d4dx-logo.png",
    address: "",
    email: "hr@d4dx.co",
    phone: "",
    website: "https://d4dx.co",
    gstin: "",
    pan: "",
  },
  idCard: {
    address: "",
    website: "",
    email: "mail@d4dx.co",
    phone: "9895989800",
  },
  attendance: {
    workingDays: [1, 2, 3, 4, 5],
    saturdaysOff: [],
    officeStart: "09:30",
    officeEnd: "18:30",
    graceMinutes: 15,
    earlyLeaveGraceMinutes: 15,
    fullDayMinutes: 480,
    halfDayMinutes: 240,
    missingCheckoutAfter: "21:00",
    officialMovementCountsAsWork: true,
    personalMovementDeducted: false,
    allowSelfCheckIn: true,
    qrCheckIn: false,
    trackingStartDate: "",
  },
  attendanceCodes: {
    codes: [
      { key: "wo", code: "WO", label: "Weekly off", color: "#111827", kind: "off", active: true },
      { key: "comp", code: "Comp", label: "Compensatory", color: "#1F2937", kind: "leave", leaveType: "CO", active: true },
      { key: "hl", code: "HL", label: "Half day leave", color: "#6B21A8", kind: "half_leave", active: true },
      { key: "lop", code: "LOP", label: "Loss of pay", color: "#DC2626", kind: "unpaid", leaveType: "LOP", active: true },
      { key: "x", code: "X", label: "No pay", color: "#6B7280", kind: "unpaid", active: true },
      { key: "hlop", code: "HLOP", label: "Half day loss of pay", color: "#EF4444", kind: "half_unpaid", leaveType: "LOP", active: true },
      { key: "hml", code: "HML", label: "Half day medical leave", color: "#86EFAC", kind: "half_leave", leaveType: "SL", active: true },
      { key: "p", code: "P", label: "Present in office", color: "#16A34A", kind: "present", active: true },
      { key: "od", code: "OD", label: "On duty", color: "#2563EB", kind: "present", active: true },
      { key: "l", code: "L", label: "Company provided leave", color: "#B91C1C", kind: "off", active: true },
      { key: "cl", code: "CL", label: "Casual leave", color: "#F97316", kind: "leave", leaveType: "CL", active: true },
      { key: "ml", code: "ML", label: "Medical leave", color: "#EAB308", kind: "leave", leaveType: "SL", active: true },
    ],
    auto: { present: "p", halfDay: "hlop", absent: "lop", weeklyOff: "wo", holiday: "l", leave: "cl", halfLeave: "hl" },
  },
  movement: {
    categories: [
      { key: "client_meeting", label: "Client meeting", official: true, requiresApproval: false, active: true },
      { key: "official_business", label: "Official business", official: true, requiresApproval: false, active: true },
      { key: "project_work", label: "Project-related work", official: true, requiresApproval: false, active: true },
      { key: "personal", label: "Personal work", official: false, requiresApproval: true, active: true },
      { key: "medical", label: "Medical or emergency", official: false, requiresApproval: true, active: true },
      { key: "other", label: "Other authorised purpose", official: true, requiresApproval: true, active: true },
    ],
    overdueGraceMinutes: 10,
    requireExpectedReturn: true,
    alternativeEntryMaxDays: 7,
  },
  leave: {
    yearStartMonth: 1,
    allowNegativeBalance: false,
    countWeekendsInLeave: false,
    compOffClaimDays: 30,
  },
  payroll: {
    components: [
      { key: "hra", name: "House rent allowance", type: "earning", calc: "percent_basic", value: 40, appliesTo: ["employee"], active: true },
      { key: "conveyance", name: "Conveyance allowance", type: "earning", calc: "fixed", value: 1600, appliesTo: ["employee"], active: false },
      { key: "pf", name: "Provident fund (employee)", type: "deduction", calc: "percent_basic", value: 12, cap: 1800, appliesTo: ["employee"], active: false },
      { key: "pt", name: "Professional tax", type: "deduction", calc: "fixed", value: 200, appliesTo: ["employee"], active: false },
    ],
    payDay: 1,
    lopBasis: "working_days",
  },
  projectStatuses: [
    { key: "enquiry", label: "Enquiry", tone: "gray", category: "enquiry" },
    { key: "planning", label: "Planning", tone: "purple", category: "planning" },
    { key: "in_progress", label: "In progress", tone: "blue", category: "active" },
    { key: "on_hold", label: "On hold", tone: "amber", category: "hold" },
    { key: "under_review", label: "Under review", tone: "orange", category: "review" },
    { key: "completed", label: "Completed", tone: "green", category: "completed" },
    { key: "cancelled", label: "Cancelled", tone: "gray", category: "cancelled" },
  ],
  taskStatuses: [
    { key: "todo", label: "To do", tone: "gray", category: "open" },
    { key: "in_progress", label: "In progress", tone: "blue", category: "active" },
    { key: "in_review", label: "In review", tone: "purple", category: "review" },
    { key: "blocked", label: "Blocked", tone: "red", category: "blocked" },
    { key: "done", label: "Done", tone: "green", category: "done" },
    { key: "cancelled", label: "Cancelled", tone: "gray", category: "cancelled" },
  ],
  pipelineStages: [
    { key: "new", label: "New lead", tone: "gray", category: "open", probability: 5 },
    { key: "contacted", label: "Contacted", tone: "blue", category: "open", probability: 10 },
    { key: "requirement", label: "Requirement gathering", tone: "blue", category: "open", probability: 25 },
    { key: "proposal_prep", label: "Proposal preparation", tone: "purple", category: "open", probability: 40 },
    { key: "proposal_sent", label: "Proposal sent", tone: "purple", category: "open", probability: 55 },
    { key: "negotiation", label: "Negotiation", tone: "amber", category: "open", probability: 75 },
    { key: "won", label: "Won", tone: "green", category: "won", probability: 100 },
    { key: "lost", label: "Lost", tone: "red", category: "lost", probability: 0 },
  ],
  employmentStatuses: [
    { key: "active", label: "Active", tone: "green", category: "active" },
    { key: "on_leave", label: "On leave", tone: "blue", category: "leave" },
    { key: "notice", label: "Notice period", tone: "amber", category: "notice" },
    { key: "resigned", label: "Resigned", tone: "gray", category: "exited" },
    { key: "terminated", label: "Terminated", tone: "red", category: "exited" },
    { key: "inactive", label: "Inactive", tone: "gray", category: "inactive" },
    { key: "internship_completed", label: "Internship completed", tone: "green", category: "exited" },
  ],
  documentCategories: [
    { key: "passport_photo", label: "Passport size photo", required: true, appliesTo: ["employee", "trainee", "intern"], hasExpiry: false, confidential: false },
    { key: "id_proof", label: "ID proof (Aadhaar / Passport)", required: true, appliesTo: ["employee", "trainee", "intern"], hasExpiry: false, confidential: true },
    { key: "pan", label: "PAN card", required: true, appliesTo: ["employee", "trainee"], hasExpiry: false, confidential: true },
    { key: "address_proof", label: "Address proof", required: true, appliesTo: ["employee", "trainee", "intern"], hasExpiry: false, confidential: true },
    { key: "offer_letter", label: "Offer / appointment letter", required: true, appliesTo: ["employee", "trainee", "intern"], hasExpiry: false, confidential: true },
    { key: "agreement", label: "Employment agreement / NDA", required: true, appliesTo: ["employee", "trainee", "intern"], hasExpiry: true, confidential: true },
    { key: "education", label: "Educational certificates", required: false, appliesTo: ["employee", "trainee", "intern"], hasExpiry: false, confidential: false },
    { key: "experience", label: "Experience / relieving letters", required: false, appliesTo: ["employee"], hasExpiry: false, confidential: true },
    { key: "college_letter", label: "College internship letter", required: true, appliesTo: ["intern"], hasExpiry: false, confidential: false },
    { key: "bank", label: "Bank details proof", required: false, appliesTo: ["employee", "trainee", "intern"], hasExpiry: false, confidential: true },
    { key: "other", label: "Other", required: false, appliesTo: ["employee", "trainee", "intern"], hasExpiry: true, confidential: false },
  ],
  expenseCategories: ["Travel", "Client meeting", "Software & subscriptions", "Hardware", "Office supplies", "Internet & phone", "Marketing", "Training", "Utilities", "Rent", "Other"],
  assetCategories: ["Laptop", "Desktop", "Monitor", "Mobile phone", "Tablet", "Peripheral", "Furniture", "Network equipment", "Software licence", "Other"],
  companyAssetCategories: ["Air conditioner", "Inverter / UPS", "Battery", "Generator", "Furniture", "Appliance", "Printer / copier", "Network equipment", "CCTV / security", "Electrical fitting", "Vehicle", "Other"],
  leadSources: ["Website", "Referral", "LinkedIn", "Cold outreach", "Existing client", "Event", "Partner", "Other"],
  numbering: {
    proposalPrefix: "PRP-",
    certificatePrefix: "D4DX/INT/",
  },
  taxes: [
    { name: "CGST", rate: 9 },
    { name: "SGST", rate: 9 },
    { name: "IGST", rate: 18 },
  ],
  paymentTerms: [
    { label: "Due on receipt", days: 0 },
    { label: "Net 7", days: 7 },
    { label: "Net 15", days: 15 },
    { label: "Net 30", days: 30 },
    { label: "Net 45", days: 45 },
  ],
  bank: { accountName: "", bankName: "", branch: "", accountNumber: "", ifsc: "", upiId: "" },
  documents: {
    invoiceNotes: "Thank you for your business.",
    invoiceTerms: "Payment is due by the specified date. Please include the invoice number with your payment.",
    proposalTerms: "This proposal is valid until the date shown. Prices exclude applicable taxes unless stated.",
    payslipFooter: "This is a system-generated payslip.",
    certificateText:
      "This is to certify that {name} has successfully completed an internship with {company} as {role} from {start} to {end}. During the internship, {firstName} showed commitment, a willingness to learn and contributed to the work of the team. We wish {firstName} every success.",
    bankDetails: "",
  },
  amc: {
    categories: ["Infrastructure", "Domains and Email", "Third-Party Licences and APIs", "App Store and Platform Fees", "Monitoring and Backups", "Security", "Support and Maintenance"],
    markupPercent: 15,
    contingencyPercent: 0,
    minMarginPercent: 20,
    termMonths: 12,
    billingFrequency: "quarterly",
    paymentTermDays: 15,
    escalationPercent: 10,
    noticeDays: 30,
    renewalReminderDays: 30,
    invoiceLeadDays: 7,
    validityDays: 30,
    channelOptions: AMC_CHANNELS,
    serviceOptions: AMC_SERVICES,
    maintenanceOptions: AMC_MAINTENANCE,
    exclusionOptions: AMC_EXCLUSIONS,
    support: {
      window: "business",
      days: "Monday to Saturday",
      hours: "10:00 AM to 6:00 PM IST",
      holidays: "Closed on company holidays; P1 issues are handled on call.",
      channels: AMC_CHANNELS,
      severities: [
        { level: "P1", label: "Critical: system down or data loss", response: "1 hour", resolution: "8 hours" },
        { level: "P2", label: "High: a major feature is not working", response: "4 hours", resolution: "2 business days" },
        { level: "P3", label: "Medium: minor issue with a workaround", response: "1 business day", resolution: "5 business days" },
        { level: "P4", label: "Low: cosmetic issue or question", response: "2 business days", resolution: "Next scheduled release" },
      ],
      uptime: "99.5%",
      includedHours: 8,
      carryForward: false,
      hourlyRate: 1500,
      costPerHour: 600,
      pricing: "hours",
      fixedMonthly: 0,
      services: AMC_SERVICES,
      maintenance: AMC_MAINTENANCE,
      exclusions: AMC_EXCLUSIONS,
      onsiteVisits: 0,
      serviceCredits: "",
    },
  },
  notifications: {
    inApp: true,
    email: false,
    events: Object.fromEntries(NOTIFICATION_EVENTS.map((e) => [e.key, true])),
    reminderDaysBefore: 7,
  },
  data: {
    auditRetentionDays: 1095,
    notificationRetentionDays: 180,
    backupRetentionCount: 14,
    autoBackup: true,
  },
  security: {
    sessionHours: 12,
    rememberDays: 30,
  },
};
