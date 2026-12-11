/**
 * Placeholders client document templates can use (Document templates). Pure and client-safe: the editor lists them,
 * `validateTemplate` checks against them, and previews fill them with the samples.
 *
 *   {{amc.total}}                a value
 *   {{list.services}}            a bulleted list (on its own line) or a comma-separated list (inside a sentence)
 *   {{table.price}}              a table built from the AMC (on its own line)
 *   {{clause.payment}}           a clause from the clause library (on its own line)
 *   {{#if covers.mobile_app}} … {{/if}}   shown only when the condition holds ({{#if !x}} for the opposite); not nested
 */
import type { DocBlock } from "@/lib/models/amc";

export type DocTable = Omit<Extract<DocBlock, { type: "table" }>, "type" | "key">;

export interface DocContext {
  scalars: Record<string, string>;
  lists: Record<string, string[]>;
  tables: Record<string, DocTable>;
  flags: Record<string, boolean>;
}

export interface PlaceholderDef {
  key: string;
  label: string;
  sample: string;
}

export const SCALAR_GROUPS: { title: string; items: PlaceholderDef[] }[] = [
  {
    title: "Company",
    items: [
      { key: "company.name", label: "Company name", sample: "D4DX Innovations LLP" },
      { key: "company.legalName", label: "Legal name", sample: "D4DX Innovations LLP" },
      { key: "company.address", label: "Address", sample: "Kozhikode, Kerala" },
      { key: "company.email", label: "Email", sample: "hello@d4dx.co" },
      { key: "company.phone", label: "Phone", sample: "+91 90000 00000" },
      { key: "company.website", label: "Website", sample: "d4dx.co" },
      { key: "company.gstin", label: "GSTIN", sample: "32ABCDE1234F1Z5" },
      { key: "company.pan", label: "PAN", sample: "ABCDE1234F" },
    ],
  },
  {
    title: "Client",
    items: [
      { key: "client.name", label: "Client name", sample: "Acme Retail Pvt Ltd" },
      { key: "client.contactPerson", label: "Contact person", sample: "Priya Nair" },
      { key: "client.contactDesignation", label: "Contact designation", sample: "IT Manager" },
      { key: "client.attention", label: "Contact person, designation", sample: "Priya Nair, IT Manager" },
      { key: "client.email", label: "Email", sample: "it@acme.example" },
      { key: "client.phone", label: "Phone", sample: "+91 98000 00000" },
      { key: "client.address", label: "Address", sample: "MG Road, Kochi, Kerala 682016" },
      { key: "client.gstin", label: "GSTIN", sample: "32AAACA1234B1Z9" },
    ],
  },
  {
    title: "AMC",
    items: [
      { key: "amc.number", label: "AMC number", sample: "AMC-0001" },
      { key: "amc.version", label: "Version", sample: "1" },
      { key: "amc.title", label: "Title", sample: "Website and app maintenance 2027" },
      { key: "amc.startDate", label: "Start date", sample: "1 Jan 2027" },
      { key: "amc.endDate", label: "End date", sample: "31 Dec 2027" },
      { key: "amc.term", label: "Term", sample: "1 year" },
      { key: "amc.billing", label: "Billing", sample: "quarterly in advance" },
      { key: "amc.validUntil", label: "Quotation valid until", sample: "31 Dec 2026" },
      { key: "amc.fee", label: "Fee before GST", sample: "₹2,25,395.10" },
      { key: "amc.discount", label: "Discount", sample: "₹0.00" },
      { key: "amc.tax", label: "GST amount", sample: "₹40,571.12" },
      { key: "amc.taxes", label: "GST applied", sample: "CGST 9% + SGST 9%" },
      { key: "amc.total", label: "Total incl. GST", sample: "₹2,65,966.22" },
      { key: "amc.totalInWords", label: "Total in words", sample: "Rupees Two Lakh Sixty-Five Thousand Nine Hundred Sixty-Six and Twenty-Two Paise Only" },
      { key: "amc.annualFee", label: "Fee per year before GST", sample: "₹2,25,395.10" },
      { key: "amc.instalments", label: "Number of instalments", sample: "4" },
      { key: "amc.instalmentAmount", label: "Instalment incl. GST", sample: "₹66,491.56" },
      { key: "amc.paymentTerms", label: "Invoice payment term", sample: "15 days" },
      { key: "amc.escalation", label: "Renewal price increase", sample: "10%" },
      { key: "amc.notice", label: "Notice period", sample: "30 days" },
      { key: "amc.vendorPriceChange", label: "Vendor price changes", sample: "Changes in third-party prices during the term are passed on to the client." },
    ],
  },
  {
    title: "Support",
    items: [
      { key: "support.window", label: "Support window", sample: "Mon–Sat, 10:00–18:00 IST" },
      { key: "support.holidays", label: "Holidays", sample: "Closed on national holidays" },
      { key: "support.includedHours", label: "Included hours a month", sample: "8" },
      { key: "support.hourlyRate", label: "Hourly rate", sample: "₹1,500.00" },
      { key: "support.monthlyFee", label: "Fixed monthly support fee", sample: "₹12,000.00" },
      { key: "support.uptime", label: "Uptime target", sample: "99.5%" },
      { key: "support.carryForward", label: "Unused hours rule", sample: "Unused hours lapse at the end of each month." },
      { key: "support.onsiteVisits", label: "On-site visits", sample: "4 in the term" },
      { key: "support.serviceCredits", label: "Service credits", sample: "5% of the monthly fee for each 0.5% below the uptime target" },
    ],
  },
  { title: "General", items: [{ key: "today", label: "Today's date", sample: "11 Dec 2026" }] },
];

export const SCALARS: PlaceholderDef[] = SCALAR_GROUPS.flatMap((g) => g.items);

export const LISTS: { key: string; label: string; sample: string[] }[] = [
  { key: "list.services", label: "Support services", sample: ["Bug fixes", "Security patches", "Minor content updates"] },
  { key: "list.maintenance", label: "Preventive maintenance", sample: ["Monthly backups check", "Quarterly dependency updates"] },
  { key: "list.exclusions", label: "Not covered", sample: ["New features", "Third-party outages"] },
  { key: "list.systems", label: "Systems covered", sample: ["acme.example (Website)", "Acme Shop (Mobile app)"] },
  { key: "list.channels", label: "Support channels", sample: ["Email", "Phone", "WhatsApp"] },
  { key: "list.projects", label: "Linked projects", sample: ["Acme e-commerce · PRJ-0012"] },
];

export const TABLES: { key: string; label: string; sample: DocTable }[] = [
  {
    key: "table.price",
    label: "Price breakdown",
    sample: {
      head: ["Item", "Detail", "Amount (Rs.)"],
      rows: [
        ["Maintenance & support", "1 year", "1,80,000.00"],
        ["Cloud hosting", "Monthly · 1 server", "45,395.10"],
        ["AMC fee", "", "2,25,395.10"],
        ["CGST 9% + SGST 9%", "", "40,571.12"],
        ["Total", "", "2,65,966.22"],
      ],
      align: ["left", "left", "right"],
    },
  },
  {
    key: "table.schedule",
    label: "Billing schedule",
    sample: {
      head: ["#", "Period", "Invoice date", "Amount (Rs.)", "GST (Rs.)", "Total (Rs.)"],
      rows: [
        ["1", "1 Jan 2027 – 31 Mar 2027", "1 Jan 2027", "56,348.78", "10,142.78", "66,491.56"],
        ["2", "1 Apr 2027 – 30 Jun 2027", "1 Apr 2027", "56,348.78", "10,142.78", "66,491.56"],
      ],
      align: ["left", "left", "left", "right", "right", "right"],
    },
  },
  {
    key: "table.systems",
    label: "Systems covered",
    sample: { head: ["System", "Type", "Stack", "Accounts held by"], rows: [["acme.example", "Website", "Next.js", "Client"]] },
  },
  {
    key: "table.severities",
    label: "Response and resolution times",
    sample: {
      head: ["Severity", "Meaning", "Response", "Resolution"],
      rows: [
        ["P1", "System down", "1 hour", "8 hours"],
        ["P2", "Major feature broken", "4 hours", "2 business days"],
      ],
    },
  },
  {
    key: "table.actuals",
    label: "Billed at actuals / paid directly",
    sample: { head: ["Item", "How it is charged", "Rate"], rows: [["SMS credits", "Billed at actuals", "Rs. 0.25 / SMS"]] },
  },
];

export const FLAGS: { key: string; label: string; sample: boolean }[] = [
  { key: "covers.website", label: "Covers a website", sample: true },
  { key: "covers.web_app", label: "Covers a web app", sample: false },
  { key: "covers.mobile_app", label: "Covers a mobile app", sample: true },
  { key: "covers.server", label: "Covers a server", sample: false },
  { key: "covers.domain", label: "Covers a domain", sample: true },
  { key: "covers.mailbox", label: "Covers mailboxes", sample: false },
  { key: "support.24x7", label: "24×7 support", sample: false },
  { key: "support.uptime", label: "Has an uptime target", sample: true },
  { key: "support.carryForward", label: "Unused hours carry forward", sample: false },
  { key: "support.fixed", label: "Fixed monthly support fee", sample: false },
  { key: "amc.hasActuals", label: "Has items billed at actuals", sample: true },
  { key: "amc.hasOneTime", label: "Has one-time charges", sample: false },
  { key: "amc.hasDiscount", label: "Has a discount", sample: false },
  { key: "billing.monthly", label: "Billed monthly", sample: false },
  { key: "billing.quarterly", label: "Billed quarterly", sample: true },
  { key: "billing.half_yearly", label: "Billed half-yearly", sample: false },
  { key: "billing.annual", label: "Billed annually", sample: false },
];

/** Context filled with the sample values, for template previews. */
export function sampleContext(): DocContext {
  return {
    scalars: Object.fromEntries(SCALARS.map((p) => [p.key, p.sample])),
    lists: Object.fromEntries(LISTS.map((l) => [l.key, l.sample])),
    tables: Object.fromEntries(TABLES.map((t) => [t.key, t.sample])),
    flags: Object.fromEntries(FLAGS.map((f) => [f.key, f.sample])),
  };
}

/** Clause keys: lowercase letters, digits and underscores, starting with a letter. */
export const CLAUSE_KEY = /^[a-z][a-z0-9_]{1,39}$/;
