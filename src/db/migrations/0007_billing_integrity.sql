-- Financial history is never overwritten (manifest §7.2, APPROACH §6).

-- 1. Append-only ledgers.
CREATE OR REPLACE FUNCTION forbid_ledger_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION '% rows cannot be changed or deleted; add a correcting row instead', TG_TABLE_NAME
    USING ERRCODE = 'restrict_violation';
END $$;
--> statement-breakpoint
CREATE TRIGGER invoice_line_items_append_only BEFORE UPDATE OR DELETE ON invoice_line_items FOR EACH ROW EXECUTE FUNCTION forbid_ledger_change();
--> statement-breakpoint
CREATE TRIGGER payment_allocations_append_only BEFORE UPDATE OR DELETE ON payment_allocations FOR EACH ROW EXECUTE FUNCTION forbid_ledger_change();
--> statement-breakpoint
CREATE TRIGGER credit_transactions_append_only BEFORE UPDATE OR DELETE ON credit_transactions FOR EACH ROW EXECUTE FUNCTION forbid_ledger_change();
--> statement-breakpoint
CREATE TRIGGER deposit_transactions_append_only BEFORE UPDATE OR DELETE ON deposit_transactions FOR EACH ROW EXECUTE FUNCTION forbid_ledger_change();
--> statement-breakpoint
CREATE TRIGGER payment_reversals_append_only BEFORE UPDATE OR DELETE ON payment_reversals FOR EACH ROW EXECUTE FUNCTION forbid_ledger_change();
--> statement-breakpoint
CREATE TRIGGER rent_invoices_no_delete BEFORE DELETE ON rent_invoices FOR EACH ROW EXECUTE FUNCTION forbid_ledger_change();
--> statement-breakpoint
CREATE TRIGGER payments_no_delete BEFORE DELETE ON payments FOR EACH ROW EXECUTE FUNCTION forbid_ledger_change();
--> statement-breakpoint
CREATE TRIGGER rent_receipts_no_delete BEFORE DELETE ON rent_receipts FOR EACH ROW EXECUTE FUNCTION forbid_ledger_change();
--> statement-breakpoint
CREATE TRIGGER invoice_line_items_no_truncate BEFORE TRUNCATE ON invoice_line_items FOR EACH STATEMENT EXECUTE FUNCTION forbid_ledger_change();
--> statement-breakpoint
CREATE TRIGGER payment_allocations_no_truncate BEFORE TRUNCATE ON payment_allocations FOR EACH STATEMENT EXECUTE FUNCTION forbid_ledger_change();
--> statement-breakpoint
CREATE TRIGGER credit_transactions_no_truncate BEFORE TRUNCATE ON credit_transactions FOR EACH STATEMENT EXECUTE FUNCTION forbid_ledger_change();
--> statement-breakpoint
CREATE TRIGGER deposit_transactions_no_truncate BEFORE TRUNCATE ON deposit_transactions FOR EACH STATEMENT EXECUTE FUNCTION forbid_ledger_change();
--> statement-breakpoint
CREATE TRIGGER payment_reversals_no_truncate BEFORE TRUNCATE ON payment_reversals FOR EACH STATEMENT EXECUTE FUNCTION forbid_ledger_change();
--> statement-breakpoint
CREATE TRIGGER rent_invoices_no_truncate BEFORE TRUNCATE ON rent_invoices FOR EACH STATEMENT EXECUTE FUNCTION forbid_ledger_change();
--> statement-breakpoint
CREATE TRIGGER payments_no_truncate BEFORE TRUNCATE ON payments FOR EACH STATEMENT EXECUTE FUNCTION forbid_ledger_change();
--> statement-breakpoint
CREATE TRIGGER rent_receipts_no_truncate BEFORE TRUNCATE ON rent_receipts FOR EACH STATEMENT EXECUTE FUNCTION forbid_ledger_change();
--> statement-breakpoint

-- 2. Posted documents only change status.
CREATE OR REPLACE FUNCTION rent_invoices_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (NEW.organization_id, NEW.property_id, NEW.unit_id, NEW.tenancy_id, NEW.number, NEW.kind, NEW.period_start, NEW.period_end, NEW.issue_date, NEW.currency, NEW.created_at, NEW.created_by_user_id)
     IS DISTINCT FROM
     (OLD.organization_id, OLD.property_id, OLD.unit_id, OLD.tenancy_id, OLD.number, OLD.kind, OLD.period_start, OLD.period_end, OLD.issue_date, OLD.currency, OLD.created_at, OLD.created_by_user_id) THEN
    RAISE EXCEPTION 'an issued invoice cannot be rewritten; adjust or void it' USING ERRCODE = 'restrict_violation';
  END IF;
  IF OLD.status = 'void' THEN
    RAISE EXCEPTION 'a void invoice cannot change' USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER rent_invoices_guard BEFORE UPDATE ON rent_invoices FOR EACH ROW EXECUTE FUNCTION rent_invoices_guard();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION payments_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (NEW.organization_id, NEW.property_id, NEW.tenancy_id, NEW.payer_renter_id, NEW.amount_paise, NEW.currency, NEW.method, NEW.paid_on, NEW.reference, NEW.notes, NEW.idempotency_key, NEW.provider, NEW.provider_event_id, NEW.created_at, NEW.created_by_user_id)
     IS DISTINCT FROM
     (OLD.organization_id, OLD.property_id, OLD.tenancy_id, OLD.payer_renter_id, OLD.amount_paise, OLD.currency, OLD.method, OLD.paid_on, OLD.reference, OLD.notes, OLD.idempotency_key, OLD.provider, OLD.provider_event_id, OLD.created_at, OLD.created_by_user_id)
     OR (OLD.status = 'reversed') THEN
    RAISE EXCEPTION 'a recorded payment cannot be edited; reverse it and record it again' USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER payments_guard BEFORE UPDATE ON payments FOR EACH ROW EXECUTE FUNCTION payments_guard();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION rent_receipts_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (NEW.organization_id, NEW.payment_id, NEW.number, NEW.snapshot, NEW.issued_at) IS DISTINCT FROM (OLD.organization_id, OLD.payment_id, OLD.number, OLD.snapshot, OLD.issued_at)
     OR OLD.status = 'cancelled' THEN
    RAISE EXCEPTION 'a receipt cannot be changed, only cancelled' USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER rent_receipts_guard BEFORE UPDATE ON rent_receipts FOR EACH ROW EXECUTE FUNCTION rent_receipts_guard();
--> statement-breakpoint

-- 3. Totals always agree with their ledgers (checked at commit).
CREATE OR REPLACE FUNCTION check_invoice_balances() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  inv_id uuid;
  inv record;
  lines bigint;
  paid bigint;
BEGIN
  -- Separate branches: a row only has one of these columns.
  IF TG_TABLE_NAME = 'rent_invoices' THEN inv_id := NEW.id; ELSE inv_id := NEW.invoice_id; END IF;
  SELECT total_paise, amount_paid_paise INTO inv FROM rent_invoices WHERE id = inv_id;
  SELECT coalesce(sum(amount_paise), 0) INTO lines FROM invoice_line_items WHERE invoice_id = inv_id;
  SELECT coalesce(sum(amount_paise), 0) INTO paid FROM payment_allocations WHERE invoice_id = inv_id;
  IF inv.total_paise <> lines THEN
    RAISE EXCEPTION 'invoice % total % does not equal its line items %', inv_id, inv.total_paise, lines USING ERRCODE = 'check_violation';
  END IF;
  IF inv.amount_paid_paise <> paid THEN
    RAISE EXCEPTION 'invoice % amount paid % does not equal its allocations %', inv_id, inv.amount_paid_paise, paid USING ERRCODE = 'check_violation';
  END IF;
  RETURN NULL;
END $$;
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER rent_invoices_balances AFTER INSERT OR UPDATE ON rent_invoices DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION check_invoice_balances();
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER invoice_line_items_balances AFTER INSERT ON invoice_line_items DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION check_invoice_balances();
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER payment_allocations_balances AFTER INSERT ON payment_allocations DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION check_invoice_balances();
--> statement-breakpoint

-- Every rupee of a payment is either on an invoice or held as credit; a reversed payment nets to zero.
CREATE OR REPLACE FUNCTION check_payment_accounted() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  pay_id uuid;
  pay record;
  placed bigint;
BEGIN
  IF TG_TABLE_NAME = 'payments' THEN pay_id := NEW.id; ELSE pay_id := NEW.payment_id; END IF;
  IF pay_id IS NULL THEN RETURN NULL; END IF;
  SELECT amount_paise, status INTO pay FROM payments WHERE id = pay_id;
  SELECT coalesce((SELECT sum(amount_paise) FROM payment_allocations WHERE payment_id = pay_id), 0)
       + coalesce((SELECT sum(amount_paise) FROM credit_transactions WHERE payment_id = pay_id AND kind IN ('overpayment', 'reversal')), 0)
    INTO placed;
  IF placed <> (CASE WHEN pay.status = 'recorded' THEN pay.amount_paise ELSE 0 END) THEN
    RAISE EXCEPTION 'payment % is not fully accounted for (% placed)', pay_id, placed USING ERRCODE = 'check_violation';
  END IF;
  RETURN NULL;
END $$;
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER payments_accounted AFTER INSERT OR UPDATE ON payments DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION check_payment_accounted();
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER payment_allocations_accounted AFTER INSERT ON payment_allocations DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION check_payment_accounted();
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER credit_transactions_accounted AFTER INSERT ON credit_transactions DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION check_payment_accounted();
--> statement-breakpoint

-- Credit and deposit balances never go below zero.
CREATE OR REPLACE FUNCTION check_tenancy_ledger_balance() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  bal bigint;
BEGIN
  EXECUTE format('SELECT coalesce(sum(amount_paise), 0) FROM %I WHERE tenancy_id = $1', TG_TABLE_NAME) INTO bal USING NEW.tenancy_id;
  IF bal < 0 THEN
    RAISE EXCEPTION '% balance for tenancy % would be negative (%)', TG_TABLE_NAME, NEW.tenancy_id, bal USING ERRCODE = 'check_violation';
  END IF;
  RETURN NULL;
END $$;
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER credit_transactions_balance AFTER INSERT ON credit_transactions DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION check_tenancy_ledger_balance();
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER deposit_transactions_balance AFTER INSERT ON deposit_transactions DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION check_tenancy_ledger_balance();
