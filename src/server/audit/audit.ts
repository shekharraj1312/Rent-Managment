import "server-only";
import { auditLogs } from "@/db/schema";
import type { DbOrTx } from "@/server/db";

export type AuditActor =
  | { type: "user"; userId: string }
  | { type: "system" }
  | { type: "platform_admin"; userId: string };

export interface AuditEvent {
  organizationId: string | null;
  actor: AuditActor;
  /** dot.separated verb, e.g. "organization.created", "payment.recorded" */
  action: string;
  entityType: string;
  entityId?: string | null;
  /** Never put secrets, OTPs, tokens or identity document data here. */
  metadata?: Record<string, unknown>;
  ipAddress?: string | null;
  userAgent?: string | null;
}

/** Write inside the same transaction as the change it describes. */
export async function writeAudit(dbx: DbOrTx, e: AuditEvent): Promise<void> {
  await dbx.insert(auditLogs).values({
    organizationId: e.organizationId,
    actorType: e.actor.type,
    actorUserId: e.actor.type === "system" ? null : e.actor.userId,
    action: e.action,
    entityType: e.entityType,
    entityId: e.entityId ?? null,
    metadata: e.metadata ?? {},
    ipAddress: e.ipAddress ?? null,
    userAgent: e.userAgent?.slice(0, 500) ?? null,
  });
}
