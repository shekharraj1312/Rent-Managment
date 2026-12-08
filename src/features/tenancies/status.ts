import type { BusinessDate } from "@/lib/business-dates";

export const TENANCY_STATUSES = ["draft", "pending_approval", "scheduled", "active", "notice_given", "expired", "moved_out", "cancelled"] as const;
export type TenancyStatus = (typeof TENANCY_STATUSES)[number];

export const TENANCY_STATUS_LABELS: Record<TenancyStatus, string> = {
  draft: "Draft",
  pending_approval: "Pending approval",
  scheduled: "Upcoming",
  active: "Active",
  notice_given: "Notice given",
  expired: "Expired",
  moved_out: "Moved out",
  cancelled: "Cancelled",
};

/** Statuses that hold the unit (match the exclusion constraint in migration 0005). */
export const HOLDING_STATUSES = ["pending_approval", "scheduled", "active", "notice_given"] as const;
export const CURRENT_STATUSES = ["scheduled", "active", "notice_given"] as const;
export const DRAFT_STATUSES = ["draft", "pending_approval"] as const;
export const PAST_STATUSES = ["expired", "moved_out", "cancelled"] as const;

export type TenancyFlag = "starts_soon" | "term_ended" | "move_out_overdue" | "ending_soon";

/**
 * What to show for a tenancy today. A scheduled tenancy whose start date has
 * arrived is shown as active even before the daily job promotes it, so the
 * screen is never wrong about who lives there.
 */
export function effectiveTenancyStatus(t: { status: TenancyStatus; startDate: BusinessDate; endDate: BusinessDate | null }, today: BusinessDate) {
  const status: TenancyStatus = t.status === "scheduled" && t.startDate <= today ? "active" : t.status;
  let flag: TenancyFlag | null = null;
  if (status === "active" && t.endDate && t.endDate < today) flag = "term_ended";
  else if (status === "notice_given" && t.endDate && t.endDate < today) flag = "move_out_overdue";
  return { status, flag, label: flag === "term_ended" ? "Term ended" : flag === "move_out_overdue" ? "Move-out due" : TENANCY_STATUS_LABELS[status] };
}

export function statusBadgeVariant(status: TenancyStatus, flag: TenancyFlag | null): "default" | "secondary" | "success" | "warning" | "destructive" | "outline" {
  if (flag) return "warning";
  switch (status) {
    case "active":
      return "success";
    case "scheduled":
    case "pending_approval":
      return "default";
    case "notice_given":
      return "warning";
    case "cancelled":
      return "destructive";
    default:
      return "secondary";
  }
}

/** Rent terms in force on `date`: the latest with effectiveFrom ≤ date, else the first. */
export function termsOn<T extends { effectiveFrom: BusinessDate }>(terms: T[], date: BusinessDate): T | null {
  if (terms.length === 0) return null;
  const sorted = [...terms].sort((a, b) => (a.effectiveFrom < b.effectiveFrom ? -1 : 1));
  let current: T = sorted[0]!;
  for (const t of sorted) if (t.effectiveFrom <= date) current = t;
  return current;
}
