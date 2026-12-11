import { index, sqliteTable, uniqueIndex } from "drizzle-orm/sqlite-core";
import { bool, createdAt, date, int, json, num, pk, ref, text, timestamps, type FileRef, type HistoryEntry, type Id } from "./_base";

/** How often a cost recurs. `per_use` items are never part of the fixed fee (always billed at actuals). */
export type AmcFrequency = "monthly" | "quarterly" | "half_yearly" | "annual" | "one_time" | "per_use";
/** How often the client is invoiced for the AMC fee. */
export type AmcBillingFrequency = "monthly" | "quarterly" | "half_yearly" | "annual";
/**
 * `included`: bundled into the "Maintenance & support" fee · `pass_through`: listed separately with its price ·
 * `actuals`: billed at actual usage (estimate shown, not in the fee) · `client_direct`: the client pays the vendor.
 */
export type AmcCharging = "included" | "pass_through" | "actuals" | "client_direct";
export type AmcCurrency = "INR" | "USD";
export type AmcLevel = "mandatory" | "recommended" | "optional";
export type AmcSystemKind = "website" | "web_app" | "mobile_app" | "server" | "domain" | "mailbox" | "other";
export type AmcStatus = "draft" | "sent" | "negotiation" | "accepted" | "rejected" | "active" | "terminated";

export interface AmcSeverity {
  level: string;
  label: string;
  response: string;
  resolution: string;
}

/** Support coverage of an AMC (FRS §15.8) — also the default carried by a package. */
export interface AmcSupport {
  window: "business" | "24x7";
  days: string;
  hours: string;
  holidays: string;
  channels: string[];
  severities: AmcSeverity[];
  uptime: string;
  includedHours: number;
  carryForward: boolean;
  /** Price per support hour charged to the client. */
  hourlyRate: number;
  /** Internal cost per support hour (`amc.costs` only). */
  costPerHour: number;
  pricing: "hours" | "fixed";
  /** Monthly support fee when `pricing` is `fixed`. */
  fixedMonthly: number;
  services: string[];
  maintenance: string[];
  exclusions: string[];
  onsiteVisits: number;
  serviceCredits: string;
}

export interface AmcSystem {
  _id?: Id;
  kind: AmcSystemKind;
  name: string;
  stack?: string;
  environment?: string;
  ownership: "client" | "d4dx";
  credentialsAt?: string;
}

/** One priced line of an AMC. `unitCost` / `costCurrency` / `markupPercent` are internal (`amc.costs`). */
export interface AmcLine {
  _id?: Id;
  catalogItem?: Id;
  name: string;
  details?: string;
  category: string;
  frequency: AmcFrequency;
  unit: string;
  quantity: number;
  /** Answer to the catalog item's note question. */
  answer?: string;
  unitCost: number;
  costCurrency: AmcCurrency;
  markupPercent: number;
  /** Selling price per unit per period, in INR. */
  unitPrice: number;
  charging: AmcCharging;
  sac?: string;
  vendor?: string;
  plan?: string;
}

export interface AmcInstalment {
  _id?: Id;
  seq: number;
  dueOn: string;
  periodStart: string;
  periodEnd: string;
  /** Pre-tax recurring part. */
  recurring: number;
  /** Pre-tax one-time part (instalment 1 only). */
  oneTime: number;
  amount: number;
  tax: number;
  total: number;
  invoice?: Id;
}

export interface AmcDocumentChoice {
  template: Id;
  title: string;
  /** This AMC's own copy of the template body (placeholders still apply); the template itself is unchanged. */
  bodyOverride?: string;
}

export interface AmcAcceptance {
  method: "online" | "signed_copy";
  name: string;
  designation?: string;
  email?: string;
  at: Date;
  /** Day the agreement was signed (signed copies) or accepted. */
  on: string;
  ip?: string;
  by?: Id;
  byName?: string;
  version: number;
}

/** Everything priced and promised in an AMC — also each revision's snapshot. */
export interface AmcContent {
  title: string;
  projects: Id[];
  validUntil?: string;
  systems: AmcSystem[];
  lines: AmcLine[];
  support: AmcSupport;
  startDate: string;
  endDate: string;
  termMonths: number;
  billingFrequency: AmcBillingFrequency;
  discountPercent: number;
  contingencyPercent: number;
  taxes: { name: string; rate: number }[];
  fxRate: number;
  escalationPercent: number;
  noticeDays: number;
  paymentTermDays: number;
  vendorPriceChange: "absorb" | "pass_on";
  documents: AmcDocumentChoice[];
  recurringFee: number;
  oneTimeFee: number;
  contingency: number;
  discount: number;
  net: number;
  taxTotal: number;
  total: number;
  costTotal: number;
  margin: number;
  marginPercent: number;
  instalments: AmcInstalment[];
}

export interface AmcRevision {
  _id?: Id;
  version: number;
  snapshot: AmcContent;
  note?: string;
  by?: Id;
  byName?: string;
  at: Date;
}

/** Cost items used to price AMCs (FRS §15.5). */
export const AmcCatalogItem = sqliteTable(
  "amc_catalog_items",
  {
    _id: pk(),
    name: text().notNull(),
    description: text(),
    category: text().notNull(),
    frequency: text().$type<AmcFrequency>().notNull().default("monthly"),
    unit: text().notNull().default("unit"),
    cost: num().notNull().default(0),
    costCurrency: text().$type<AmcCurrency>().notNull().default("INR"),
    markupPercent: num().notNull().default(0),
    /** Fixed selling price per unit per period (INR); null = cost × (1 + markup). */
    sellPrice: num(),
    charging: text().$type<AmcCharging>().notNull().default("included"),
    sac: text(),
    level: text().$type<AmcLevel>().notNull().default("optional"),
    /** Asked when the item is added to an AMC; the answer is the line's quantity (e.g. "How many mailboxes?"). */
    quantityQuestion: text(),
    /** Asked when the item is added; the answer is kept on the line (e.g. "Which domain?"). */
    noteQuestion: text(),
    active: bool().notNull().default(true),
    createdBy: ref(),
    ...timestamps(),
  },
  (t) => [index("amc_catalog_items_category").on(t.category)],
);
export type IAmcCatalogItem = typeof AmcCatalogItem.$inferSelect;

export interface AmcPackageItem {
  catalogItem: Id;
  quantity: number;
}

/** Ready-made starting points (Basic / Standard / Premium …); every AMC built from one stays editable. */
export const AmcPackage = sqliteTable("amc_packages", {
  _id: pk(),
  name: text().notNull(),
  description: text(),
  items: json<AmcPackageItem[]>()
    .notNull()
    .$defaultFn(() => []),
  support: json<AmcSupport>().notNull(),
  active: bool().notNull().default(true),
  createdBy: ref(),
  ...timestamps(),
});
export type IAmcPackage = typeof AmcPackage.$inferSelect;

/** Annual Maintenance Contracts (FRS §15.4–15.10). Cost / margin columns are internal (`amc.costs`). */
export const Amc = sqliteTable(
  "amcs",
  {
    _id: pk(),
    amcNo: text().notNull(),
    version: int().notNull().default(1),
    client: ref().notNull(),
    owner: ref(),
    // AmcContent fields
    title: text().notNull(),
    projects: json<Id[]>()
      .notNull()
      .$defaultFn(() => []),
    validUntil: text(),
    systems: json<AmcSystem[]>()
      .notNull()
      .$defaultFn(() => []),
    lines: json<AmcLine[]>()
      .notNull()
      .$defaultFn(() => []),
    support: json<AmcSupport>().notNull(),
    startDate: text().notNull(),
    endDate: text().notNull(),
    termMonths: int().notNull().default(12),
    billingFrequency: text().$type<AmcBillingFrequency>().notNull().default("quarterly"),
    discountPercent: num().notNull().default(0),
    contingencyPercent: num().notNull().default(0),
    taxes: json<{ name: string; rate: number }[]>()
      .notNull()
      .$defaultFn(() => []),
    fxRate: num().notNull().default(0),
    escalationPercent: num().notNull().default(0),
    noticeDays: int().notNull().default(30),
    paymentTermDays: int().notNull().default(15),
    vendorPriceChange: text().$type<"absorb" | "pass_on">().notNull().default("pass_on"),
    documents: json<AmcDocumentChoice[]>()
      .notNull()
      .$defaultFn(() => []),
    recurringFee: num().notNull().default(0),
    oneTimeFee: num().notNull().default(0),
    contingency: num().notNull().default(0),
    discount: num().notNull().default(0),
    net: num().notNull().default(0),
    taxTotal: num().notNull().default(0),
    total: num().notNull().default(0),
    costTotal: num().notNull().default(0),
    margin: num().notNull().default(0),
    marginPercent: num().notNull().default(0),
    instalments: json<AmcInstalment[]>()
      .notNull()
      .$defaultFn(() => []),
    // workflow
    status: text().$type<AmcStatus>().notNull().default("draft"),
    marginApprovedBy: ref(),
    marginApprovedByName: text(),
    marginApprovedAt: date(),
    sentAt: date(),
    decidedAt: date(),
    decisionNote: text(),
    acceptance: json<AmcAcceptance>(),
    contract: ref(),
    attachments: json<FileRef[]>()
      .notNull()
      .$defaultFn(() => []),
    revisions: json<AmcRevision[]>()
      .notNull()
      .$defaultFn(() => []),
    history: json<HistoryEntry[]>()
      .notNull()
      .$defaultFn(() => []),
    createdBy: ref(),
    ...timestamps(),
  },
  (t) => [uniqueIndex("amcs_amc_no").on(t.amcNo), index("amcs_client").on(t.client), index("amcs_status").on(t.status)],
);
export type IAmc = typeof Amc.$inferSelect;

/** A rendered document block: rich HTML, or a data table built from the AMC. */
export type DocBlock = { type: "html"; html: string } | { type: "table"; key: string; head: string[]; rows: string[][]; align?: ("left" | "right")[] };

/** A document as it was sent for one AMC version — frozen, so later template edits never change it. */
export const AmcDocument = sqliteTable(
  "amc_documents",
  {
    _id: pk(),
    amc: ref().notNull(),
    amcVersion: int().notNull(),
    template: ref(),
    templateVersion: int().notNull().default(0),
    title: text().notNull(),
    blocks: json<DocBlock[]>()
      .notNull()
      .$defaultFn(() => []),
    createdAt: createdAt(),
  },
  (t) => [index("amc_documents_amc").on(t.amc, t.amcVersion)],
);
export type IAmcDocument = typeof AmcDocument.$inferSelect;
