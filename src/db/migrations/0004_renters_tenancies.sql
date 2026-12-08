ALTER TABLE "property_units" ADD CONSTRAINT "property_units_org_property_id_uq" UNIQUE("organization_id","property_id","id");--> statement-breakpoint
CREATE TYPE "public"."billing_period" AS ENUM('calendar_month', 'anniversary');--> statement-breakpoint
CREATE TYPE "public"."communication_preference" AS ENUM('whatsapp', 'sms', 'email', 'none');--> statement-breakpoint
CREATE TYPE "public"."first_period_rule" AS ENUM('prorate', 'full', 'skip');--> statement-breakpoint
CREATE TYPE "public"."notice_party" AS ENUM('landlord', 'renter');--> statement-breakpoint
CREATE TYPE "public"."renter_verification" AS ENUM('not_verified', 'verified', 'failed');--> statement-breakpoint
CREATE TYPE "public"."tenancy_status" AS ENUM('draft', 'pending_approval', 'scheduled', 'active', 'notice_given', 'expired', 'moved_out', 'cancelled');--> statement-breakpoint
CREATE TYPE "public"."terms_reason" AS ENUM('initial', 'renewal', 'revision');--> statement-breakpoint
CREATE TABLE "renters" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"full_name" text NOT NULL,
	"phone_number" text NOT NULL,
	"email" text,
	"address" text,
	"occupation" text,
	"occupants" smallint,
	"emergency_contact_name" text,
	"emergency_contact_phone" text,
	"emergency_contact_consent" boolean DEFAULT false NOT NULL,
	"verification_status" "renter_verification" DEFAULT 'not_verified' NOT NULL,
	"verification_notes" text,
	"communication_preference" "communication_preference" DEFAULT 'whatsapp' NOT NULL,
	"communication_consent_at" timestamp with time zone,
	"notes" text,
	"status" "record_status" DEFAULT 'active' NOT NULL,
	"archived_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by_user_id" uuid,
	"updated_by_user_id" uuid,
	CONSTRAINT "renters_org_id_uq" UNIQUE("organization_id","id"),
	CONSTRAINT "renters_phone_chk" CHECK ("renters"."phone_number" ~ '^\+91[6-9][0-9]{9}$'),
	CONSTRAINT "renters_occupants_chk" CHECK ("renters"."occupants" is null or "renters"."occupants" between 1 and 50),
	CONSTRAINT "renters_emergency_consent_chk" CHECK ("renters"."emergency_contact_phone" is null or "renters"."emergency_contact_consent"),
	CONSTRAINT "renters_archived_chk" CHECK (("renters"."status" = 'archived') = ("renters"."archived_at" is not null))
);
--> statement-breakpoint
CREATE TABLE "tenancies" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"property_id" uuid NOT NULL,
	"unit_id" uuid NOT NULL,
	"status" "tenancy_status" DEFAULT 'draft' NOT NULL,
	"start_date" date NOT NULL,
	"end_date" date,
	"billing_period" "billing_period" DEFAULT 'calendar_month' NOT NULL,
	"first_period_rule" "first_period_rule" DEFAULT 'prorate' NOT NULL,
	"due_day" smallint DEFAULT 5 NOT NULL,
	"grace_days" smallint DEFAULT 3 NOT NULL,
	"notice_period_days" smallint DEFAULT 30 NOT NULL,
	"deposit_agreed_paise" bigint DEFAULT 0 NOT NULL,
	"currency" text DEFAULT 'INR' NOT NULL,
	"maintenance_arrangement" text,
	"escalation_percent" numeric(5, 2),
	"escalation_every_months" smallint,
	"agreement_reference" text,
	"notes" text,
	"activated_at" timestamp with time zone,
	"activated_by_user_id" uuid,
	"notice_given_on" date,
	"notice_given_by" "notice_party",
	"end_date_before_notice" date,
	"cancelled_at" timestamp with time zone,
	"cancel_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by_user_id" uuid,
	"updated_by_user_id" uuid,
	CONSTRAINT "tenancies_org_id_uq" UNIQUE("organization_id","id"),
	CONSTRAINT "tenancies_dates_chk" CHECK ("tenancies"."end_date" is null or "tenancies"."end_date" >= "tenancies"."start_date"),
	CONSTRAINT "tenancies_due_day_chk" CHECK ("tenancies"."due_day" between 1 and 31),
	CONSTRAINT "tenancies_grace_chk" CHECK ("tenancies"."grace_days" between 0 and 60),
	CONSTRAINT "tenancies_notice_chk" CHECK ("tenancies"."notice_period_days" between 0 and 365),
	CONSTRAINT "tenancies_deposit_chk" CHECK ("tenancies"."deposit_agreed_paise" >= 0),
	CONSTRAINT "tenancies_escalation_chk" CHECK ("tenancies"."escalation_percent" is null or "tenancies"."escalation_percent" between 0 and 100),
	CONSTRAINT "tenancies_escalation_every_chk" CHECK ("tenancies"."escalation_every_months" is null or "tenancies"."escalation_every_months" between 1 and 120),
	CONSTRAINT "tenancies_notice_fields_chk" CHECK ("tenancies"."status" <> 'notice_given' or "tenancies"."notice_given_on" is not null),
	CONSTRAINT "tenancies_cancel_chk" CHECK (("tenancies"."status" = 'cancelled') = ("tenancies"."cancelled_at" is not null))
);
--> statement-breakpoint
CREATE TABLE "tenancy_events" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"tenancy_id" uuid NOT NULL,
	"type" text NOT NULL,
	"occurred_at" timestamp with time zone DEFAULT now() NOT NULL,
	"actor_user_id" uuid,
	"data" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"sequence" integer GENERATED ALWAYS AS IDENTITY (sequence name "tenancy_events_sequence_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1)
);
--> statement-breakpoint
CREATE TABLE "tenancy_renters" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"tenancy_id" uuid NOT NULL,
	"renter_id" uuid NOT NULL,
	"is_primary" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by_user_id" uuid
);
--> statement-breakpoint
CREATE TABLE "tenancy_terms_history" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"tenancy_id" uuid NOT NULL,
	"effective_from" date NOT NULL,
	"rent_paise" bigint NOT NULL,
	"maintenance_charge_paise" bigint DEFAULT 0 NOT NULL,
	"currency" text DEFAULT 'INR' NOT NULL,
	"reason" "terms_reason" NOT NULL,
	"note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by_user_id" uuid,
	CONSTRAINT "tenancy_terms_rent_chk" CHECK ("tenancy_terms_history"."rent_paise" > 0),
	CONSTRAINT "tenancy_terms_maintenance_chk" CHECK ("tenancy_terms_history"."maintenance_charge_paise" >= 0)
);
--> statement-breakpoint
ALTER TABLE "renters" ADD CONSTRAINT "renters_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "renters" ADD CONSTRAINT "renters_created_by_user_id_user_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "renters" ADD CONSTRAINT "renters_updated_by_user_id_user_id_fk" FOREIGN KEY ("updated_by_user_id") REFERENCES "public"."user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tenancies" ADD CONSTRAINT "tenancies_activated_by_user_id_user_id_fk" FOREIGN KEY ("activated_by_user_id") REFERENCES "public"."user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tenancies" ADD CONSTRAINT "tenancies_created_by_user_id_user_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tenancies" ADD CONSTRAINT "tenancies_updated_by_user_id_user_id_fk" FOREIGN KEY ("updated_by_user_id") REFERENCES "public"."user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tenancies" ADD CONSTRAINT "tenancies_unit_fk" FOREIGN KEY ("organization_id","property_id","unit_id") REFERENCES "public"."property_units"("organization_id","property_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tenancies" ADD CONSTRAINT "tenancies_property_fk" FOREIGN KEY ("organization_id","property_id") REFERENCES "public"."properties"("organization_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tenancy_events" ADD CONSTRAINT "tenancy_events_actor_user_id_user_id_fk" FOREIGN KEY ("actor_user_id") REFERENCES "public"."user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tenancy_events" ADD CONSTRAINT "tenancy_events_tenancy_fk" FOREIGN KEY ("organization_id","tenancy_id") REFERENCES "public"."tenancies"("organization_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tenancy_renters" ADD CONSTRAINT "tenancy_renters_created_by_user_id_user_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tenancy_renters" ADD CONSTRAINT "tenancy_renters_tenancy_fk" FOREIGN KEY ("organization_id","tenancy_id") REFERENCES "public"."tenancies"("organization_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tenancy_renters" ADD CONSTRAINT "tenancy_renters_renter_fk" FOREIGN KEY ("organization_id","renter_id") REFERENCES "public"."renters"("organization_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tenancy_terms_history" ADD CONSTRAINT "tenancy_terms_history_created_by_user_id_user_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tenancy_terms_history" ADD CONSTRAINT "tenancy_terms_tenancy_fk" FOREIGN KEY ("organization_id","tenancy_id") REFERENCES "public"."tenancies"("organization_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "renters_org_phone_active_uidx" ON "renters" USING btree ("organization_id","phone_number") WHERE "renters"."status" = 'active';--> statement-breakpoint
CREATE INDEX "renters_org_name_idx" ON "renters" USING btree ("organization_id",lower("full_name"));--> statement-breakpoint
CREATE INDEX "renters_org_created_idx" ON "renters" USING btree ("organization_id","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "tenancies_org_status_idx" ON "tenancies" USING btree ("organization_id","status");--> statement-breakpoint
CREATE INDEX "tenancies_org_unit_idx" ON "tenancies" USING btree ("organization_id","unit_id");--> statement-breakpoint
CREATE INDEX "tenancies_org_property_idx" ON "tenancies" USING btree ("organization_id","property_id");--> statement-breakpoint
CREATE INDEX "tenancy_events_tenancy_idx" ON "tenancy_events" USING btree ("tenancy_id","occurred_at");--> statement-breakpoint
CREATE UNIQUE INDEX "tenancy_renters_tenancy_renter_uidx" ON "tenancy_renters" USING btree ("tenancy_id","renter_id");--> statement-breakpoint
CREATE UNIQUE INDEX "tenancy_renters_one_primary_uidx" ON "tenancy_renters" USING btree ("tenancy_id") WHERE "tenancy_renters"."is_primary";--> statement-breakpoint
CREATE INDEX "tenancy_renters_org_renter_idx" ON "tenancy_renters" USING btree ("organization_id","renter_id");--> statement-breakpoint
CREATE UNIQUE INDEX "tenancy_terms_tenancy_effective_uidx" ON "tenancy_terms_history" USING btree ("tenancy_id","effective_from");--> statement-breakpoint
