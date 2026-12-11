/**
 * A generic starting set of AMC documents and clauses, added on request from Document templates. The wording is a
 * plain-language starting point, not legal advice: the UI asks for a legal review before the templates are used.
 */

export const STARTER_CLAUSES: { key: string; title: string; body: string }[] = [
  {
    key: "payment",
    title: "Payment terms",
    body: `<h3>Payment</h3><p>The AMC fee is invoiced {{amc.billing}} over {{amc.instalments}} instalments. Each invoice is payable within {{amc.paymentTerms}} of its date. GST is charged as applicable ({{amc.taxes}}).</p><p>{{#if amc.hasOneTime}}</p><p>One-time charges are invoiced with the first instalment.</p><p>{{/if}}</p><p>{{#if amc.hasActuals}}</p><p>Items marked as billed at actuals are invoiced monthly on usage, in addition to the AMC fee.</p><p>{{/if}}</p><p>{{company.name}} may pause support for an invoice that remains unpaid 30 days after it falls due, after giving written notice.</p>`,
  },
  {
    key: "sla",
    title: "Support and service levels",
    body: `<h3>Support and service levels</h3><p>Support is available {{support.window}}. {{support.holidays}} Requests can be raised through: {{list.channels}}.</p><p>The fee includes {{support.includedHours}} hours of support a month. {{support.carryForward}} Additional hours are charged at {{support.hourlyRate}} an hour, with prior approval.</p><p>{{table.severities}}</p><p>Response times run from when a request is logged through an agreed channel and count only time inside the support window, unless 24×7 support is included.</p><p>{{#if support.uptime}}</p><p>{{company.name}} targets {{support.uptime}} availability for the systems it hosts, excluding planned maintenance announced in advance and outages of third-party providers.</p><p>{{/if}}</p>`,
  },
  {
    key: "termination",
    title: "Term, renewal and termination",
    body: `<h3>Term, renewal and termination</h3><p>This AMC runs from {{amc.startDate}} to {{amc.endDate}}. It may be renewed for a further term by mutual agreement; renewal prices may increase by up to {{amc.escalation}}.</p><p>Either party may end this AMC with {{amc.notice}} of written notice. Fees for the period already invoiced are not refundable except as stated under Refunds, and the client pays for services delivered up to the end of the notice period.</p><p>On termination, {{company.name}} will hand over credentials and data it holds for the client within 15 days, once outstanding invoices are paid.</p>`,
  },
  {
    key: "liability",
    title: "Limitation of liability",
    body: `<h3>Limitation of liability</h3><p>{{company.name}}'s total liability under this AMC is limited to the fees paid by the client in the twelve months before the claim. Neither party is liable for indirect or consequential losses, including lost profits or data that was not backed up as agreed.</p><p>{{company.name}} is not responsible for failures caused by third-party services, changes made by the client or its other vendors, or events beyond its reasonable control.</p>`,
  },
  {
    key: "confidentiality",
    title: "Confidentiality",
    body: `<h3>Confidentiality</h3><p>Each party keeps the other's confidential information, including credentials, source code, business data and these commercial terms, private, and uses it only to perform this AMC. This continues for two years after the AMC ends.</p>`,
  },
  {
    key: "privacy",
    title: "Data protection",
    body: `<h3>Data protection</h3><p>Where {{company.name}} handles personal data on the client's behalf, it does so only to provide the services, under the client's instructions, with reasonable security measures, and in line with applicable Indian data protection law. Access to production systems is limited to the staff who need it.</p>`,
  },
  {
    key: "refund",
    title: "Refunds",
    body: `<h3>Refunds</h3><p>Fees paid for a period that has started are not refunded. If {{company.name}} ends the AMC for reasons other than non-payment or breach by the client, it refunds the fee for the unused part of the paid period.</p>`,
  },
];

export const STARTER_TEMPLATES: { name: string; defaultForAmc: boolean; body: string }[] = [
  {
    name: "AMC Quotation",
    defaultForAmc: false,
    body: `<h2>Annual Maintenance Contract – Quotation</h2><p>To: {{client.name}}<br>Attention: {{client.attention}}</p><p>Reference: {{amc.number}} (version {{amc.version}}) · Valid until {{amc.validUntil}}</p><p>Thank you for the opportunity. This quotation covers maintenance and support for the systems below from {{amc.startDate}} to {{amc.endDate}} ({{amc.term}}).</p><h3>Systems covered</h3><p>{{table.systems}}</p><h3>What is included</h3><p>{{list.services}}</p><h3>Preventive maintenance</h3><p>{{list.maintenance}}</p><h3>Price</h3><p>{{table.price}}</p><p>Total: <strong>{{amc.total}}</strong> ({{amc.totalInWords}}), invoiced {{amc.billing}}.</p><p>{{#if amc.hasActuals}}</p><h3>Billed separately</h3><p>{{table.actuals}}</p><p>{{/if}}</p><h3>Not covered</h3><p>{{list.exclusions}}</p><p>{{clause.payment}}</p><p>{{clause.sla}}</p><p>To accept, sign below or use the acceptance link shared with this quotation.</p>`,
  },
  {
    name: "AMC Agreement",
    defaultForAmc: false,
    body: `<h2>Annual Maintenance Agreement</h2><p>This agreement is between {{company.legalName}}, {{company.address}} ("{{company.name}}"), and {{client.name}}, {{client.address}} ("the client"), for AMC {{amc.number}}.</p><h3>Scope</h3><p>{{company.name}} will maintain and support the following systems:</p><p>{{table.systems}}</p><p>Services included:</p><p>{{list.services}}</p><p>Not covered:</p><p>{{list.exclusions}}</p><h3>Fees and schedule</h3><p>The AMC fee is {{amc.fee}} plus GST, {{amc.total}} in total, invoiced as follows:</p><p>{{table.schedule}}</p><p>{{amc.vendorPriceChange}}</p><p>{{clause.payment}}</p><p>{{clause.sla}}</p><p>{{clause.confidentiality}}</p><p>{{clause.privacy}}</p><p>{{clause.liability}}</p><p>{{clause.refund}}</p><p>{{clause.termination}}</p><p>Signed for and on behalf of both parties on the dates below.</p>`,
  },
];
