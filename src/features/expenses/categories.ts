/** Manifest §5.10 categories (client-safe). */
export const EXPENSE_CATEGORIES = [
  "repairs",
  "painting",
  "plumbing",
  "electrical",
  "cleaning",
  "property_tax",
  "insurance",
  "utilities",
  "society_charges",
  "brokerage",
  "other",
] as const;
export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number];

export const EXPENSE_CATEGORY_LABELS: Record<ExpenseCategory, string> = {
  repairs: "Repairs and maintenance",
  painting: "Painting",
  plumbing: "Plumbing",
  electrical: "Electrical",
  cleaning: "Cleaning",
  property_tax: "Property tax",
  insurance: "Insurance",
  utilities: "Utilities paid by owner",
  society_charges: "Society / maintenance charges",
  brokerage: "Brokerage",
  other: "Other",
};
