CREATE TYPE "public"."expense_category" AS ENUM('repairs', 'painting', 'plumbing', 'electrical', 'cleaning', 'property_tax', 'insurance', 'utilities', 'society_charges', 'brokerage', 'other');--> statement-breakpoint
CREATE TYPE "public"."expense_status" AS ENUM('recorded', 'void');--> statement-breakpoint
CREATE TYPE "public"."maintenance_category" AS ENUM('plumbing', 'electrical', 'appliance', 'carpentry', 'painting', 'cleaning', 'pest_control', 'structural', 'other');--> statement-breakpoint
CREATE TYPE "public"."maintenance_comment_kind" AS ENUM('comment', 'status_change');--> statement-breakpoint
CREATE TYPE "public"."maintenance_priority" AS ENUM('low', 'normal', 'high', 'urgent');--> statement-breakpoint
CREATE TYPE "public"."maintenance_status" AS ENUM('open', 'in_progress', 'resolved', 'closed');--> statement-breakpoint
CREATE TYPE "public"."notification_channel" AS ENUM('in_app', 'email');--> statement-breakpoint
CREATE TYPE "public"."notification_kind" AS ENUM('rent_due_soon', 'rent_due_today', 'rent_overdue', 'manual_reminder', 'payment_received', 'maintenance_raised', 'maintenance_updated', 'portal_invitation');--> statement-breakpoint
CREATE TYPE "public"."notification_status" AS ENUM('pending', 'sent', 'failed', 'skipped');--> statement-breakpoint
CREATE TABLE "expenses" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"property_id" uuid NOT NULL,
	"unit_id" uuid,
	"category" "expense_category" NOT NULL,
	"amount_paise" bigint NOT NULL,
	"currency" text DEFAULT 'INR' NOT NULL,
	"expense_date" date NOT NULL,
	"payee" text,
	"description" text,
	"method" "payment_method",
	"reference" text,
	"maintenance_ticket_id" uuid,
	"status" "expense_status" DEFAULT 'recorded' NOT NULL,
	"void_reason" text,
	"voided_at" timestamp with time zone,
	"voided_by_user_id" uuid,
	"created_by_user_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "expenses_amount_chk" CHECK ("expenses"."amount_paise" > 0),
	CONSTRAINT "expenses_currency_chk" CHECK ("expenses"."currency" = 'INR'),
	CONSTRAINT "expenses_void_chk" CHECK (("expenses"."status" = 'void') = ("expenses"."voided_at" is not null and "expenses"."void_reason" is not null))
);
--> statement-breakpoint
CREATE TABLE "maintenance_comments" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"ticket_id" uuid NOT NULL,
	"kind" "maintenance_comment_kind" DEFAULT 'comment' NOT NULL,
	"body" text,
	"from_status" "maintenance_status",
	"to_status" "maintenance_status",
	"internal" boolean DEFAULT false NOT NULL,
	"author_user_id" uuid,
	"author_renter_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "maintenance_comments_body_chk" CHECK ("maintenance_comments"."kind" <> 'comment' or length(trim(coalesce("maintenance_comments"."body", ''))) between 1 and 2000),
	CONSTRAINT "maintenance_comments_status_chk" CHECK (("maintenance_comments"."kind" = 'status_change') = ("maintenance_comments"."to_status" is not null)),
	CONSTRAINT "maintenance_comments_renter_public_chk" CHECK ("maintenance_comments"."author_renter_id" is null or not "maintenance_comments"."internal")
);
--> statement-breakpoint
CREATE TABLE "maintenance_tickets" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"property_id" uuid NOT NULL,
	"unit_id" uuid NOT NULL,
	"tenancy_id" uuid,
	"title" text NOT NULL,
	"description" text,
	"category" "maintenance_category" DEFAULT 'other' NOT NULL,
	"priority" "maintenance_priority" DEFAULT 'normal' NOT NULL,
	"status" "maintenance_status" DEFAULT 'open' NOT NULL,
	"raised_by_user_id" uuid NOT NULL,
	"raised_by_renter_id" uuid,
	"resolved_at" timestamp with time zone,
	"closed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "maintenance_tickets_org_id_uq" UNIQUE("organization_id","id"),
	CONSTRAINT "maintenance_tickets_title_chk" CHECK (length(trim("maintenance_tickets"."title")) between 3 and 120),
	CONSTRAINT "maintenance_tickets_resolved_chk" CHECK ("maintenance_tickets"."status" not in ('resolved','closed') or "maintenance_tickets"."resolved_at" is not null),
	CONSTRAINT "maintenance_tickets_closed_chk" CHECK (("maintenance_tickets"."status" = 'closed') = ("maintenance_tickets"."closed_at" is not null)),
	CONSTRAINT "maintenance_tickets_renter_tenancy_chk" CHECK ("maintenance_tickets"."raised_by_renter_id" is null or "maintenance_tickets"."tenancy_id" is not null)
);
--> statement-breakpoint
CREATE TABLE "notifications" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"kind" "notification_kind" NOT NULL,
	"channel" "notification_channel" NOT NULL,
	"recipient_user_id" uuid,
	"recipient_renter_id" uuid,
	"to_address" text,
	"title" text NOT NULL,
	"body" text NOT NULL,
	"link" text,
	"invoice_id" uuid,
	"tenancy_id" uuid,
	"ticket_id" uuid,
	"status" "notification_status" DEFAULT 'pending' NOT NULL,
	"provider" text,
	"error" text,
	"idempotency_key" text NOT NULL,
	"attempts" bigint DEFAULT 0 NOT NULL,
	"sent_at" timestamp with time zone,
	"read_at" timestamp with time zone,
	"created_by_user_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "notifications_org_idempotency_uq" UNIQUE("organization_id","idempotency_key"),
	CONSTRAINT "notifications_recipient_chk" CHECK (("notifications"."recipient_user_id" is not null) <> ("notifications"."recipient_renter_id" is not null)),
	CONSTRAINT "notifications_email_chk" CHECK ("notifications"."channel" <> 'email' or "notifications"."to_address" is not null),
	CONSTRAINT "notifications_read_chk" CHECK ("notifications"."read_at" is null or "notifications"."channel" = 'in_app')
);
--> statement-breakpoint
CREATE TABLE "portal_invitations" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"renter_id" uuid NOT NULL,
	"token_hash" text NOT NULL,
	"status" "invitation_status" DEFAULT 'pending' NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"invited_by_user_id" uuid NOT NULL,
	"accepted_by_user_id" uuid,
	"accepted_at" timestamp with time zone,
	"revoked_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "renter_user_links" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"renter_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"invitation_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"revoked_at" timestamp with time zone,
	"revoked_by_user_id" uuid
);
--> statement-breakpoint
ALTER TABLE "organization_settings" ADD COLUMN "reminders_enabled" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "organization_settings" ADD COLUMN "reminder_days_before" smallint[] DEFAULT '{5,1,0}'::smallint[] NOT NULL;--> statement-breakpoint
ALTER TABLE "organization_settings" ADD COLUMN "overdue_reminder_every_days" smallint DEFAULT 7 NOT NULL;--> statement-breakpoint
ALTER TABLE "organization_settings" ADD COLUMN "overdue_reminder_max" smallint DEFAULT 3 NOT NULL;--> statement-breakpoint
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_voided_by_user_id_user_id_fk" FOREIGN KEY ("voided_by_user_id") REFERENCES "public"."user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_created_by_user_id_user_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_property_fk" FOREIGN KEY ("organization_id","property_id") REFERENCES "public"."properties"("organization_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_unit_fk" FOREIGN KEY ("organization_id","property_id","unit_id") REFERENCES "public"."property_units"("organization_id","property_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_ticket_fk" FOREIGN KEY ("organization_id","maintenance_ticket_id") REFERENCES "public"."maintenance_tickets"("organization_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "maintenance_comments" ADD CONSTRAINT "maintenance_comments_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "maintenance_comments" ADD CONSTRAINT "maintenance_comments_author_user_id_user_id_fk" FOREIGN KEY ("author_user_id") REFERENCES "public"."user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "maintenance_comments" ADD CONSTRAINT "maintenance_comments_ticket_fk" FOREIGN KEY ("organization_id","ticket_id") REFERENCES "public"."maintenance_tickets"("organization_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "maintenance_comments" ADD CONSTRAINT "maintenance_comments_renter_fk" FOREIGN KEY ("organization_id","author_renter_id") REFERENCES "public"."renters"("organization_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "maintenance_tickets" ADD CONSTRAINT "maintenance_tickets_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "maintenance_tickets" ADD CONSTRAINT "maintenance_tickets_raised_by_user_id_user_id_fk" FOREIGN KEY ("raised_by_user_id") REFERENCES "public"."user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "maintenance_tickets" ADD CONSTRAINT "maintenance_tickets_unit_fk" FOREIGN KEY ("organization_id","property_id","unit_id") REFERENCES "public"."property_units"("organization_id","property_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "maintenance_tickets" ADD CONSTRAINT "maintenance_tickets_tenancy_fk" FOREIGN KEY ("organization_id","tenancy_id") REFERENCES "public"."tenancies"("organization_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "maintenance_tickets" ADD CONSTRAINT "maintenance_tickets_renter_fk" FOREIGN KEY ("organization_id","raised_by_renter_id") REFERENCES "public"."renters"("organization_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_recipient_user_id_user_id_fk" FOREIGN KEY ("recipient_user_id") REFERENCES "public"."user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_created_by_user_id_user_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_renter_fk" FOREIGN KEY ("organization_id","recipient_renter_id") REFERENCES "public"."renters"("organization_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_invoice_fk" FOREIGN KEY ("organization_id","invoice_id") REFERENCES "public"."rent_invoices"("organization_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_tenancy_fk" FOREIGN KEY ("organization_id","tenancy_id") REFERENCES "public"."tenancies"("organization_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "portal_invitations" ADD CONSTRAINT "portal_invitations_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "portal_invitations" ADD CONSTRAINT "portal_invitations_invited_by_user_id_user_id_fk" FOREIGN KEY ("invited_by_user_id") REFERENCES "public"."user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "portal_invitations" ADD CONSTRAINT "portal_invitations_accepted_by_user_id_user_id_fk" FOREIGN KEY ("accepted_by_user_id") REFERENCES "public"."user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "portal_invitations" ADD CONSTRAINT "portal_invitations_renter_fk" FOREIGN KEY ("organization_id","renter_id") REFERENCES "public"."renters"("organization_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "renter_user_links" ADD CONSTRAINT "renter_user_links_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "renter_user_links" ADD CONSTRAINT "renter_user_links_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "renter_user_links" ADD CONSTRAINT "renter_user_links_revoked_by_user_id_user_id_fk" FOREIGN KEY ("revoked_by_user_id") REFERENCES "public"."user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "renter_user_links" ADD CONSTRAINT "renter_user_links_renter_fk" FOREIGN KEY ("organization_id","renter_id") REFERENCES "public"."renters"("organization_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "expenses_org_date_idx" ON "expenses" USING btree ("organization_id","expense_date");--> statement-breakpoint
CREATE INDEX "maintenance_comments_ticket_idx" ON "maintenance_comments" USING btree ("ticket_id","created_at");--> statement-breakpoint
CREATE INDEX "maintenance_tickets_org_status_idx" ON "maintenance_tickets" USING btree ("organization_id","status");--> statement-breakpoint
CREATE INDEX "maintenance_tickets_org_tenancy_idx" ON "maintenance_tickets" USING btree ("organization_id","tenancy_id");--> statement-breakpoint
CREATE INDEX "notifications_user_inbox_idx" ON "notifications" USING btree ("recipient_user_id","created_at") WHERE "notifications"."channel" = 'in_app';--> statement-breakpoint
CREATE INDEX "notifications_renter_inbox_idx" ON "notifications" USING btree ("recipient_renter_id","created_at") WHERE "notifications"."channel" = 'in_app';--> statement-breakpoint
CREATE INDEX "notifications_org_created_idx" ON "notifications" USING btree ("organization_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "portal_invitations_token_uidx" ON "portal_invitations" USING btree ("token_hash");--> statement-breakpoint
CREATE UNIQUE INDEX "portal_invitations_pending_renter_uidx" ON "portal_invitations" USING btree ("renter_id") WHERE "portal_invitations"."status" = 'pending';--> statement-breakpoint
CREATE UNIQUE INDEX "renter_user_links_renter_live_uidx" ON "renter_user_links" USING btree ("renter_id") WHERE "renter_user_links"."revoked_at" is null;--> statement-breakpoint
CREATE INDEX "renter_user_links_user_idx" ON "renter_user_links" USING btree ("user_id");--> statement-breakpoint
ALTER TABLE "organization_settings" ADD CONSTRAINT "organization_settings_reminder_days_chk" CHECK (cardinality("organization_settings"."reminder_days_before") <= 5 and 0 <= all("organization_settings"."reminder_days_before") and 15 >= all("organization_settings"."reminder_days_before"));--> statement-breakpoint
ALTER TABLE "organization_settings" ADD CONSTRAINT "organization_settings_overdue_chk" CHECK ("organization_settings"."overdue_reminder_every_days" between 1 and 30 and "organization_settings"."overdue_reminder_max" between 0 and 10);