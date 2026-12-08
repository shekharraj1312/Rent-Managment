import { Badge } from "@/components/ui/badge";
import { UNIT_STATUS_LABELS, type UnitStatus } from "./constants";

const VARIANT: Record<UnitStatus, "success" | "default" | "warning" | "secondary" | "destructive"> = {
  vacant: "warning",
  occupied: "success",
  reserved: "default",
  maintenance: "destructive",
  inactive: "secondary",
};

export function UnitStatusBadge({ status }: { status: UnitStatus }) {
  return <Badge variant={VARIANT[status]}>{UNIT_STATUS_LABELS[status]}</Badge>;
}
