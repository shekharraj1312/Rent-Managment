-- No overlapping tenancies on a unit (manifest §5.5, APPROACH §6).
-- Enforced by Postgres, so two simultaneous activations can't both succeed.
-- Drafts, cancelled and closed tenancies don't block. end_date is inclusive;
-- a NULL end (periodic tenancy) is an unbounded range.
CREATE EXTENSION IF NOT EXISTS btree_gist;
--> statement-breakpoint
ALTER TABLE "tenancies" ADD CONSTRAINT "tenancies_no_overlap_excl"
  EXCLUDE USING gist (
    "unit_id" WITH =,
    daterange("start_date", "end_date", '[]') WITH &&
  ) WHERE ("status" IN ('pending_approval', 'scheduled', 'active', 'notice_given'));
--> statement-breakpoint
-- Rent terms are history: never edited, and deleted only while the tenancy
-- is still a draft (editing a draft replaces its initial terms).
CREATE OR REPLACE FUNCTION tenancy_terms_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    RAISE EXCEPTION 'tenancy_terms_history is append-only: UPDATE is not allowed'
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF EXISTS (SELECT 1 FROM tenancies t WHERE t.id = OLD.tenancy_id AND t.status <> 'draft') THEN
    RAISE EXCEPTION 'tenancy_terms_history: terms of a non-draft tenancy cannot be deleted'
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN OLD;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER tenancy_terms_no_update_delete
  BEFORE UPDATE OR DELETE ON tenancy_terms_history
  FOR EACH ROW EXECUTE FUNCTION tenancy_terms_guard();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION tenancy_events_block_mutation() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'tenancy_events is append-only: % is not allowed', TG_OP
    USING ERRCODE = 'insufficient_privilege';
END;
$$;
--> statement-breakpoint
CREATE TRIGGER tenancy_events_no_update_delete
  BEFORE UPDATE OR DELETE ON tenancy_events
  FOR EACH ROW EXECUTE FUNCTION tenancy_events_block_mutation();
