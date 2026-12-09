/** Client-safe labels and rules for maintenance tickets. */
export const MAINTENANCE_STATUSES = ["open", "in_progress", "resolved", "closed"] as const;
export type MaintenanceStatus = (typeof MAINTENANCE_STATUSES)[number];
export const MAINTENANCE_PRIORITIES = ["low", "normal", "high", "urgent"] as const;
export type MaintenancePriority = (typeof MAINTENANCE_PRIORITIES)[number];
export const MAINTENANCE_CATEGORIES = ["plumbing", "electrical", "appliance", "carpentry", "painting", "cleaning", "pest_control", "structural", "other"] as const;
export type MaintenanceCategory = (typeof MAINTENANCE_CATEGORIES)[number];

export const STATUS_LABELS: Record<MaintenanceStatus, string> = { open: "Open", in_progress: "In progress", resolved: "Resolved", closed: "Closed" };
export const PRIORITY_LABELS: Record<MaintenancePriority, string> = { low: "Low", normal: "Normal", high: "High", urgent: "Urgent" };
export const CATEGORY_LABELS: Record<MaintenanceCategory, string> = {
  plumbing: "Plumbing / water",
  electrical: "Electrical",
  appliance: "Appliance",
  carpentry: "Doors, windows, furniture",
  painting: "Painting / walls",
  cleaning: "Cleaning",
  pest_control: "Pests",
  structural: "Roof, leaks, structure",
  other: "Something else",
};

/** Allowed status moves. Reopening is allowed from resolved and closed. */
export const NEXT_STATUSES: Record<MaintenanceStatus, MaintenanceStatus[]> = {
  open: ["in_progress", "resolved", "closed"],
  in_progress: ["open", "resolved", "closed"],
  resolved: ["in_progress", "closed"],
  closed: ["open"],
};

export const STATUS_ACTION_LABELS: Record<MaintenanceStatus, string> = {
  open: "Reopen",
  in_progress: "Start work",
  resolved: "Mark resolved",
  closed: "Close",
};

export function statusBadgeVariant(s: MaintenanceStatus): "default" | "secondary" | "success" | "warning" {
  return s === "open" ? "warning" : s === "in_progress" ? "default" : s === "resolved" ? "success" : "secondary";
}
