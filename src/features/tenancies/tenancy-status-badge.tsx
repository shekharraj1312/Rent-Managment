import { Badge } from "@/components/ui/badge";
import type { BusinessDate } from "@/lib/business-dates";
import { effectiveTenancyStatus, statusBadgeVariant, type TenancyStatus } from "./status";

export function TenancyStatusBadge({ tenancy, today }: { tenancy: { status: TenancyStatus; startDate: BusinessDate; endDate: BusinessDate | null }; today: BusinessDate }) {
  const s = effectiveTenancyStatus(tenancy, today);
  return <Badge variant={statusBadgeVariant(s.status, s.flag)}>{s.label}</Badge>;
}
