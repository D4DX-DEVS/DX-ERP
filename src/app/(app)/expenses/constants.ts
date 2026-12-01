/** How the expense was paid at the time (informational). */
export const EXPENSE_PAYMENT_MODES = ["Cash", "UPI", "Card", "Bank transfer", "Company card", "Other"] as const;

/** How a reimbursement / company payment is recorded by Finance. */
export const EXPENSE_PAY_METHODS = ["Bank transfer", "UPI", "Cheque", "Cash", "Other"] as const;

export const EXPENSE_TYPE_LABEL = { reimbursable: "Claim", company: "Company paid" } as const;

/** Categories offered for company bills (monthly running costs). */
export const BILL_CATEGORIES = ["AI tools", "Hosting & deployment", "Software & subscriptions", "Domains & email", "Internet & phone", "Rent & utilities", "Office & supplies", "Marketing", "Other"] as const;
