-- Audit log is append-only (manifest §1.6, §12, §13.2 #8/#11).
-- Enforced in the database so no code path (or compromised app role) can rewrite history.
CREATE OR REPLACE FUNCTION audit_logs_block_mutation() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'audit_logs is append-only: % is not allowed', TG_OP
    USING ERRCODE = 'insufficient_privilege';
END;
$$;
--> statement-breakpoint
CREATE TRIGGER audit_logs_no_update_delete
  BEFORE UPDATE OR DELETE ON audit_logs
  FOR EACH ROW EXECUTE FUNCTION audit_logs_block_mutation();
--> statement-breakpoint
CREATE TRIGGER audit_logs_no_truncate
  BEFORE TRUNCATE ON audit_logs
  FOR EACH STATEMENT EXECUTE FUNCTION audit_logs_block_mutation();
--> statement-breakpoint
-- Membership status values (Better Auth stores it as text).
ALTER TABLE "member" ADD CONSTRAINT "member_status_chk"
  CHECK ("status" IN ('invited', 'active', 'suspended', 'removed'));
--> statement-breakpoint
-- A user can hold only one membership row per organization.
CREATE UNIQUE INDEX "member_org_user_uidx" ON "member" ("organization_id", "user_id");
