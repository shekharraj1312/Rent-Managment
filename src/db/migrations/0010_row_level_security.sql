-- M6: Row-level security as defence in depth (ADR-043).
--
-- The application layer remains the primary isolation boundary
-- (requireOrgContext + organizationId filters). On top of that, every
-- RentEase table that carries organization_id gets a FORCEd policy:
-- when a transaction declares its organization with
--   select set_config('app.organization_id', '<uuid>', true)
-- (see orgTx in src/server/db/org-tx.ts), rows of any other organization
-- are invisible and cannot be inserted or moved there. When the setting is
-- absent (system jobs, sign-in, renter portal, migrations) the policy is
-- permissive and the application filters apply alone.
-- Better Auth's own tables (member, invitation, ...) are left alone.

CREATE OR REPLACE FUNCTION app_org_visible(org uuid) RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT CASE
    WHEN nullif(current_setting('app.organization_id', true), '') IS NULL THEN true
    ELSE org IS NOT DISTINCT FROM nullif(current_setting('app.organization_id', true), '')::uuid
  END
$$;
--> statement-breakpoint
DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'audit_logs', 'credit_transactions', 'deposit_transactions', 'document_counters',
    'expenses', 'invoice_line_items', 'maintenance_comments', 'maintenance_tickets',
    'member_invitations', 'notifications', 'organization_settings', 'payment_allocations',
    'payment_reversals', 'payments', 'portal_invitations', 'properties',
    'property_assignments', 'property_units', 'rent_invoices', 'rent_receipts',
    'renter_user_links', 'renters', 'tenancies', 'tenancy_events', 'tenancy_renters',
    'tenancy_terms_history'
  ] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format(
      'CREATE POLICY org_isolation ON %I USING (app_org_visible(organization_id)) WITH CHECK (app_org_visible(organization_id))',
      t
    );
  END LOOP;
END $$;
