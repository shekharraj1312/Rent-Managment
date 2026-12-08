CREATE TYPE "public"."credit_kind" AS ENUM('overpayment', 'applied', 'reversal', 'refund');--> statement-breakpoint
CREATE TYPE "public"."deposit_kind" AS ENUM('received', 'deduction', 'refund', 'adjustment');--> statement-breakpoint
CREATE TYPE "public"."invoice_kind" AS ENUM('rent', 'final', 'adhoc');--> statement-breakpoint
CREATE TYPE "public"."invoice_status" AS ENUM('draft', 'open', 'partially_paid', 'paid', 'void');--> statement-breakpoint
CREATE TYPE "public"."line_item_kind" AS ENUM('rent', 'maintenance', 'charge', 'late_fee', 'tax', 'discount', 'adjustment');--> statement-breakpoint
CREATE TYPE "public"."payment_method" AS ENUM('cash', 'bank_transfer', 'upi', 'cheque', 'payment_gateway', 'deposit', 'other');--> statement-breakpoint
CREATE TYPE "public"."payment_status" AS ENUM('recorded', 'reversed');--> statement-breakpoint
CREATE TYPE "public"."receipt_status" AS ENUM('issued', 'cancelled');--> statement-breakpoint
CREATE TABLE "credit_transactions" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"tenancy_id" uuid NOT NULL,
	"kind" "credit_kind" NOT NULL,
	"amount_paise" bigint NOT NULL,
	"payment_id" uuid,
	"invoice_id" uuid,
	"note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by_user_id" uuid,
	CONSTRAINT "credit_transactions_org_id_uq" UNIQUE("organization_id","id"),
	CONSTRAINT "credit_transactions_sign_chk" CHECK (("credit_transactions"."kind" = 'overpayment' and "credit_transactions"."amount_paise" > 0) or ("credit_transactions"."kind" in ('applied','refund') and "credit_transactions"."amount_paise" < 0) or ("credit_transactions"."kind" = 'reversal' and "credit_transactions"."amount_paise" <> 0))
);
--> statement-breakpoint
CREATE TABLE "deposit_transactions" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"property_id" uuid NOT NULL,
	"tenancy_id" uuid NOT NULL,
	"kind" "deposit_kind" NOT NULL,
	"amount_paise" bigint NOT NULL,
	"method" "payment_method",
	"occurred_on" date NOT NULL,
	"reference" text,
	"note" text,
	"payment_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by_user_id" uuid,
	CONSTRAINT "deposit_transactions_sign_chk" CHECK (("deposit_transactions"."kind" = 'received' and "deposit_transactions"."amount_paise" > 0) or ("deposit_transactions"."kind" in ('deduction','refund') and "deposit_transactions"."amount_paise" < 0) or ("deposit_transactions"."kind" = 'adjustment' and "deposit_transactions"."amount_paise" <> 0)),
	CONSTRAINT "deposit_transactions_deduction_note_chk" CHECK ("deposit_transactions"."kind" <> 'deduction' or length(trim(coalesce("deposit_transactions"."note", ''))) > 0)
);
--> statement-breakpoint
CREATE TABLE "document_counters" (
	"organization_id" uuid NOT NULL,
	"document_type" text NOT NULL,
	"financial_year" text NOT NULL,
	"last_value" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "document_counters_organization_id_document_type_financial_year_pk" PRIMARY KEY("organization_id","document_type","financial_year"),
	CONSTRAINT "document_counters_value_chk" CHECK ("document_counters"."last_value" >= 0)
);
--> statement-breakpoint
CREATE TABLE "invoice_line_items" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"invoice_id" uuid NOT NULL,
	"kind" "line_item_kind" NOT NULL,
	"description" text NOT NULL,
	"amount_paise" bigint NOT NULL,
	"calculation" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by_user_id" uuid,
	CONSTRAINT "invoice_line_items_sign_chk" CHECK (("invoice_line_items"."kind" = 'discount' and "invoice_line_items"."amount_paise" < 0) or ("invoice_line_items"."kind" = 'adjustment' and "invoice_line_items"."amount_paise" <> 0) or ("invoice_line_items"."kind" not in ('discount','adjustment') and "invoice_line_items"."amount_paise" >= 0))
);
--> statement-breakpoint
CREATE TABLE "payment_allocations" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"invoice_id" uuid NOT NULL,
	"payment_id" uuid,
	"credit_transaction_id" uuid,
	"amount_paise" bigint NOT NULL,
	"reverses_allocation_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by_user_id" uuid,
	CONSTRAINT "payment_allocations_source_chk" CHECK (("payment_allocations"."payment_id" is null) <> ("payment_allocations"."credit_transaction_id" is null)),
	CONSTRAINT "payment_allocations_amount_chk" CHECK ("payment_allocations"."amount_paise" <> 0 and (("payment_allocations"."amount_paise" < 0) = ("payment_allocations"."reverses_allocation_id" is not null)))
);
--> statement-breakpoint
CREATE TABLE "payment_reversals" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"payment_id" uuid NOT NULL,
	"reason" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by_user_id" uuid,
	CONSTRAINT "payment_reversals_payment_uq" UNIQUE("payment_id"),
	CONSTRAINT "payment_reversals_reason_chk" CHECK (length(trim("payment_reversals"."reason")) >= 3)
);
--> statement-breakpoint
CREATE TABLE "payments" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"property_id" uuid NOT NULL,
	"tenancy_id" uuid NOT NULL,
	"payer_renter_id" uuid,
	"amount_paise" bigint NOT NULL,
	"currency" text DEFAULT 'INR' NOT NULL,
	"method" "payment_method" NOT NULL,
	"paid_on" date NOT NULL,
	"reference" text,
	"notes" text,
	"status" "payment_status" DEFAULT 'recorded' NOT NULL,
	"idempotency_key" uuid,
	"provider" text,
	"provider_event_id" text,
	"reversed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by_user_id" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "payments_org_id_uq" UNIQUE("organization_id","id"),
	CONSTRAINT "payments_org_idempotency_uq" UNIQUE("organization_id","idempotency_key"),
	CONSTRAINT "payments_provider_event_uq" UNIQUE("provider","provider_event_id"),
	CONSTRAINT "payments_amount_chk" CHECK ("payments"."amount_paise" > 0),
	CONSTRAINT "payments_reversed_chk" CHECK (("payments"."status" = 'reversed') = ("payments"."reversed_at" is not null)),
	CONSTRAINT "payments_provider_chk" CHECK (("payments"."provider" is null) = ("payments"."provider_event_id" is null))
);
--> statement-breakpoint
CREATE TABLE "rent_invoices" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"property_id" uuid NOT NULL,
	"unit_id" uuid NOT NULL,
	"tenancy_id" uuid NOT NULL,
	"number" text NOT NULL,
	"kind" "invoice_kind" DEFAULT 'rent' NOT NULL,
	"status" "invoice_status" DEFAULT 'open' NOT NULL,
	"period_start" date,
	"period_end" date,
	"issue_date" date NOT NULL,
	"due_date" date NOT NULL,
	"grace_days" smallint NOT NULL,
	"total_paise" bigint NOT NULL,
	"amount_paid_paise" bigint DEFAULT 0 NOT NULL,
	"currency" text DEFAULT 'INR' NOT NULL,
	"notes" text,
	"voided_at" timestamp with time zone,
	"voided_by_user_id" uuid,
	"void_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by_user_id" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "rent_invoices_org_id_uq" UNIQUE("organization_id","id"),
	CONSTRAINT "rent_invoices_org_number_uq" UNIQUE("organization_id","number"),
	CONSTRAINT "rent_invoices_total_chk" CHECK ("rent_invoices"."total_paise" >= 0),
	CONSTRAINT "rent_invoices_paid_chk" CHECK ("rent_invoices"."amount_paid_paise" >= 0 and "rent_invoices"."amount_paid_paise" <= "rent_invoices"."total_paise"),
	CONSTRAINT "rent_invoices_status_chk" CHECK ("rent_invoices"."status" = 'draft' or ("rent_invoices"."status" = 'void' and "rent_invoices"."amount_paid_paise" = 0) or "rent_invoices"."status" = (case when "rent_invoices"."amount_paid_paise" = "rent_invoices"."total_paise" then 'paid' when "rent_invoices"."amount_paid_paise" = 0 then 'open' else 'partially_paid' end)::invoice_status),
	CONSTRAINT "rent_invoices_void_chk" CHECK (("rent_invoices"."status" = 'void') = ("rent_invoices"."voided_at" is not null)),
	CONSTRAINT "rent_invoices_period_chk" CHECK (("rent_invoices"."period_start" is null) = ("rent_invoices"."period_end" is null) and ("rent_invoices"."period_end" is null or "rent_invoices"."period_end" >= "rent_invoices"."period_start")),
	CONSTRAINT "rent_invoices_rent_period_chk" CHECK ("rent_invoices"."kind" <> 'rent' or "rent_invoices"."period_start" is not null),
	CONSTRAINT "rent_invoices_due_chk" CHECK ("rent_invoices"."due_date" >= "rent_invoices"."issue_date" or "rent_invoices"."period_start" is not null),
	CONSTRAINT "rent_invoices_grace_chk" CHECK ("rent_invoices"."grace_days" between 0 and 60)
);
--> statement-breakpoint
CREATE TABLE "rent_receipts" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"payment_id" uuid NOT NULL,
	"number" text NOT NULL,
	"status" "receipt_status" DEFAULT 'issued' NOT NULL,
	"snapshot" jsonb NOT NULL,
	"issued_at" timestamp with time zone DEFAULT now() NOT NULL,
	"cancelled_at" timestamp with time zone,
	CONSTRAINT "rent_receipts_org_id_uq" UNIQUE("organization_id","id"),
	CONSTRAINT "rent_receipts_org_number_uq" UNIQUE("organization_id","number"),
	CONSTRAINT "rent_receipts_payment_uq" UNIQUE("payment_id"),
	CONSTRAINT "rent_receipts_cancel_chk" CHECK (("rent_receipts"."status" = 'cancelled') = ("rent_receipts"."cancelled_at" is not null))
);
--> statement-breakpoint
ALTER TABLE "organization_settings" ADD COLUMN "landlord_pan" text;--> statement-breakpoint
ALTER TABLE "organization_settings" ADD COLUMN "invoice_lead_days" smallint DEFAULT 5 NOT NULL;--> statement-breakpoint
ALTER TABLE "tenancies" ADD COLUMN "billing_starts_on" date;--> statement-breakpoint
ALTER TABLE "tenancies" ADD COLUMN "moved_out_on" date;--> statement-breakpoint
ALTER TABLE "tenancies" ADD COLUMN "move_out_notes" text;--> statement-breakpoint
ALTER TABLE "credit_transactions" ADD CONSTRAINT "credit_transactions_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "credit_transactions" ADD CONSTRAINT "credit_transactions_created_by_user_id_user_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "credit_transactions" ADD CONSTRAINT "credit_transactions_tenancy_fk" FOREIGN KEY ("organization_id","tenancy_id") REFERENCES "public"."tenancies"("organization_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "credit_transactions" ADD CONSTRAINT "credit_transactions_payment_fk" FOREIGN KEY ("organization_id","payment_id") REFERENCES "public"."payments"("organization_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "credit_transactions" ADD CONSTRAINT "credit_transactions_invoice_fk" FOREIGN KEY ("organization_id","invoice_id") REFERENCES "public"."rent_invoices"("organization_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "deposit_transactions" ADD CONSTRAINT "deposit_transactions_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "deposit_transactions" ADD CONSTRAINT "deposit_transactions_created_by_user_id_user_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "deposit_transactions" ADD CONSTRAINT "deposit_transactions_tenancy_fk" FOREIGN KEY ("organization_id","tenancy_id") REFERENCES "public"."tenancies"("organization_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "deposit_transactions" ADD CONSTRAINT "deposit_transactions_payment_fk" FOREIGN KEY ("organization_id","payment_id") REFERENCES "public"."payments"("organization_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "document_counters" ADD CONSTRAINT "document_counters_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoice_line_items" ADD CONSTRAINT "invoice_line_items_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoice_line_items" ADD CONSTRAINT "invoice_line_items_created_by_user_id_user_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoice_line_items" ADD CONSTRAINT "invoice_line_items_invoice_fk" FOREIGN KEY ("organization_id","invoice_id") REFERENCES "public"."rent_invoices"("organization_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_allocations" ADD CONSTRAINT "payment_allocations_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_allocations" ADD CONSTRAINT "payment_allocations_created_by_user_id_user_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_allocations" ADD CONSTRAINT "payment_allocations_invoice_fk" FOREIGN KEY ("organization_id","invoice_id") REFERENCES "public"."rent_invoices"("organization_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_allocations" ADD CONSTRAINT "payment_allocations_payment_fk" FOREIGN KEY ("organization_id","payment_id") REFERENCES "public"."payments"("organization_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_allocations" ADD CONSTRAINT "payment_allocations_credit_fk" FOREIGN KEY ("organization_id","credit_transaction_id") REFERENCES "public"."credit_transactions"("organization_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_reversals" ADD CONSTRAINT "payment_reversals_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_reversals" ADD CONSTRAINT "payment_reversals_created_by_user_id_user_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_reversals" ADD CONSTRAINT "payment_reversals_payment_fk" FOREIGN KEY ("organization_id","payment_id") REFERENCES "public"."payments"("organization_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payments" ADD CONSTRAINT "payments_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payments" ADD CONSTRAINT "payments_created_by_user_id_user_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payments" ADD CONSTRAINT "payments_tenancy_fk" FOREIGN KEY ("organization_id","tenancy_id") REFERENCES "public"."tenancies"("organization_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payments" ADD CONSTRAINT "payments_property_fk" FOREIGN KEY ("organization_id","property_id") REFERENCES "public"."properties"("organization_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payments" ADD CONSTRAINT "payments_payer_fk" FOREIGN KEY ("organization_id","payer_renter_id") REFERENCES "public"."renters"("organization_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rent_invoices" ADD CONSTRAINT "rent_invoices_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rent_invoices" ADD CONSTRAINT "rent_invoices_voided_by_user_id_user_id_fk" FOREIGN KEY ("voided_by_user_id") REFERENCES "public"."user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rent_invoices" ADD CONSTRAINT "rent_invoices_created_by_user_id_user_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rent_invoices" ADD CONSTRAINT "rent_invoices_tenancy_fk" FOREIGN KEY ("organization_id","tenancy_id") REFERENCES "public"."tenancies"("organization_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rent_invoices" ADD CONSTRAINT "rent_invoices_unit_fk" FOREIGN KEY ("organization_id","property_id","unit_id") REFERENCES "public"."property_units"("organization_id","property_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rent_receipts" ADD CONSTRAINT "rent_receipts_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rent_receipts" ADD CONSTRAINT "rent_receipts_payment_fk" FOREIGN KEY ("organization_id","payment_id") REFERENCES "public"."payments"("organization_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "credit_transactions_tenancy_idx" ON "credit_transactions" USING btree ("organization_id","tenancy_id");--> statement-breakpoint
CREATE INDEX "deposit_transactions_tenancy_idx" ON "deposit_transactions" USING btree ("organization_id","tenancy_id");--> statement-breakpoint
CREATE INDEX "deposit_transactions_property_idx" ON "deposit_transactions" USING btree ("organization_id","property_id");--> statement-breakpoint
CREATE INDEX "invoice_line_items_invoice_idx" ON "invoice_line_items" USING btree ("invoice_id");--> statement-breakpoint
CREATE UNIQUE INDEX "payment_allocations_reverses_uidx" ON "payment_allocations" USING btree ("reverses_allocation_id");--> statement-breakpoint
CREATE INDEX "payment_allocations_invoice_idx" ON "payment_allocations" USING btree ("invoice_id");--> statement-breakpoint
CREATE INDEX "payment_allocations_payment_idx" ON "payment_allocations" USING btree ("payment_id");--> statement-breakpoint
CREATE INDEX "payments_org_paid_on_idx" ON "payments" USING btree ("organization_id","paid_on");--> statement-breakpoint
CREATE INDEX "payments_org_tenancy_idx" ON "payments" USING btree ("organization_id","tenancy_id");--> statement-breakpoint
CREATE UNIQUE INDEX "rent_invoices_tenancy_period_uidx" ON "rent_invoices" USING btree ("tenancy_id","period_start") WHERE "rent_invoices"."status" <> 'void' and "rent_invoices"."kind" = 'rent';--> statement-breakpoint
CREATE INDEX "rent_invoices_org_status_due_idx" ON "rent_invoices" USING btree ("organization_id","status","due_date");--> statement-breakpoint
CREATE INDEX "rent_invoices_org_tenancy_idx" ON "rent_invoices" USING btree ("organization_id","tenancy_id");--> statement-breakpoint
CREATE INDEX "rent_invoices_org_property_idx" ON "rent_invoices" USING btree ("organization_id","property_id");--> statement-breakpoint
ALTER TABLE "organization_settings" ADD CONSTRAINT "organization_settings_pan_chk" CHECK ("organization_settings"."landlord_pan" is null or "organization_settings"."landlord_pan" ~ '^[A-Z]{5}[0-9]{4}[A-Z]$');--> statement-breakpoint
ALTER TABLE "organization_settings" ADD CONSTRAINT "organization_settings_lead_days_chk" CHECK ("organization_settings"."invoice_lead_days" between 0 and 28);--> statement-breakpoint
ALTER TABLE "tenancies" ADD CONSTRAINT "tenancies_moved_out_chk" CHECK (("tenancies"."status" = 'moved_out') = ("tenancies"."moved_out_on" is not null));