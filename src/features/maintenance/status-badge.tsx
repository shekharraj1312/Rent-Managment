import { Badge } from "@/components/ui/badge";
import { PRIORITY_LABELS, STATUS_LABELS, statusBadgeVariant, type MaintenancePriority, type MaintenanceStatus } from "./status";

export function TicketStatusBadge({ status }: { status: MaintenanceStatus }) {
  return <Badge variant={statusBadgeVariant(status)}>{STATUS_LABELS[status]}</Badge>;
}

export function PriorityBadge({ priority }: { priority: MaintenancePriority }) {
  if (priority === "normal" || priority === "low") return null;
  return <Badge variant={priority === "urgent" ? "destructive" : "warning"}>{PRIORITY_LABELS[priority]}</Badge>;
}
