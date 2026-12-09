-- M5 integrity (ADR-037, ADR-040). Reuses forbid_ledger_change() from 0007.

-- Maintenance thread is append-only.
CREATE TRIGGER maintenance_comments_append_only BEFORE UPDATE OR DELETE ON maintenance_comments FOR EACH ROW EXECUTE FUNCTION forbid_ledger_change();
--> statement-breakpoint
CREATE TRIGGER maintenance_comments_no_truncate BEFORE TRUNCATE ON maintenance_comments FOR EACH STATEMENT EXECUTE FUNCTION forbid_ledger_change();
--> statement-breakpoint
CREATE TRIGGER maintenance_tickets_no_delete BEFORE DELETE ON maintenance_tickets FOR EACH ROW EXECUTE FUNCTION forbid_ledger_change();
--> statement-breakpoint

-- Expenses are financial history: recorded once, then only voided.
CREATE TRIGGER expenses_no_delete BEFORE DELETE ON expenses FOR EACH ROW EXECUTE FUNCTION forbid_ledger_change();
--> statement-breakpoint
CREATE TRIGGER expenses_no_truncate BEFORE TRUNCATE ON expenses FOR EACH STATEMENT EXECUTE FUNCTION forbid_ledger_change();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION expenses_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.status = 'void' THEN
    RAISE EXCEPTION 'a void expense cannot change' USING ERRCODE = 'restrict_violation';
  END IF;
  IF (NEW.organization_id, NEW.property_id, NEW.unit_id, NEW.category, NEW.amount_paise, NEW.currency, NEW.expense_date, NEW.payee, NEW.description, NEW.method, NEW.reference, NEW.maintenance_ticket_id, NEW.created_by_user_id, NEW.created_at)
     IS DISTINCT FROM
     (OLD.organization_id, OLD.property_id, OLD.unit_id, OLD.category, OLD.amount_paise, OLD.currency, OLD.expense_date, OLD.payee, OLD.description, OLD.method, OLD.reference, OLD.maintenance_ticket_id, OLD.created_by_user_id, OLD.created_at) THEN
    RAISE EXCEPTION 'a recorded expense cannot be edited; void it and record it again' USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER expenses_guard BEFORE UPDATE ON expenses FOR EACH ROW EXECUTE FUNCTION expenses_guard();
--> statement-breakpoint

-- Notification history is kept: no deletes; only delivery fields and read time change.
CREATE TRIGGER notifications_no_delete BEFORE DELETE ON notifications FOR EACH ROW EXECUTE FUNCTION forbid_ledger_change();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION notifications_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (NEW.organization_id, NEW.kind, NEW.channel, NEW.recipient_user_id, NEW.recipient_renter_id, NEW.to_address, NEW.title, NEW.body, NEW.idempotency_key, NEW.created_at)
     IS DISTINCT FROM
     (OLD.organization_id, OLD.kind, OLD.channel, OLD.recipient_user_id, OLD.recipient_renter_id, OLD.to_address, OLD.title, OLD.body, OLD.idempotency_key, OLD.created_at) THEN
    RAISE EXCEPTION 'a notification cannot be rewritten' USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER notifications_guard BEFORE UPDATE ON notifications FOR EACH ROW EXECUTE FUNCTION notifications_guard();
--> statement-breakpoint

-- A renter login can only be revoked, never repointed.
CREATE OR REPLACE FUNCTION renter_user_links_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' OR (NEW.organization_id, NEW.renter_id, NEW.user_id, NEW.created_at) IS DISTINCT FROM (OLD.organization_id, OLD.renter_id, OLD.user_id, OLD.created_at)
     OR OLD.revoked_at IS NOT NULL THEN
    RAISE EXCEPTION 'a portal link can only be revoked' USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER renter_user_links_guard BEFORE UPDATE OR DELETE ON renter_user_links FOR EACH ROW EXECUTE FUNCTION renter_user_links_guard();
