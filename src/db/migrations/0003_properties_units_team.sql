-- Composite-FK target so property_assignments can never reference another organization's member.
ALTER TABLE "member" ADD CONSTRAINT "member_org_id_uq" UNIQUE ("organization_id", "id");--> statement-breakpoint
CREATE TYPE "public"."area_unit" AS ENUM('sq_ft', 'sq_m', 'sq_yd');--> statement-breakpoint
CREATE TYPE "public"."furnishing" AS ENUM('unfurnished', 'semi_furnished', 'fully_furnished');--> statement-breakpoint
CREATE TYPE "public"."invitation_status" AS ENUM('pending', 'accepted', 'revoked');--> statement-breakpoint
CREATE TYPE "public"."property_type" AS ENUM('independent_house', 'apartment_building', 'apartment', 'shop', 'office', 'warehouse', 'other_residential', 'other_commercial');--> statement-breakpoint
CREATE TYPE "public"."record_status" AS ENUM('active', 'archived');--> statement-breakpoint
CREATE TYPE "public"."unit_status" AS ENUM('vacant', 'occupied', 'reserved', 'maintenance', 'inactive');--> statement-breakpoint
CREATE TABLE "properties" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"name" text NOT NULL,
	"type" "property_type" NOT NULL,
	"address_line1" text NOT NULL,
	"address_line2" text,
	"locality" text,
	"city" text NOT NULL,
	"district" text,
	"state" text NOT NULL,
	"pin_code" text NOT NULL,
	"country" text DEFAULT 'IN' NOT NULL,
	"latitude" numeric(9, 6),
	"longitude" numeric(9, 6),
	"description" text,
	"amenities" text[] DEFAULT '{}'::text[] NOT NULL,
	"owner_name" text,
	"owner_phone" text,
	"status" "record_status" DEFAULT 'active' NOT NULL,
	"archived_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by_user_id" uuid,
	"updated_by_user_id" uuid,
	CONSTRAINT "properties_org_id_uq" UNIQUE("organization_id","id"),
	CONSTRAINT "properties_pin_chk" CHECK ("properties"."pin_code" ~ '^[1-9][0-9]{5}$'),
	CONSTRAINT "properties_lat_chk" CHECK ("properties"."latitude" is null or "properties"."latitude" between -90 and 90),
	CONSTRAINT "properties_lng_chk" CHECK ("properties"."longitude" is null or "properties"."longitude" between -180 and 180),
	CONSTRAINT "properties_archived_chk" CHECK (("properties"."status" = 'archived') = ("properties"."archived_at" is not null))
);
--> statement-breakpoint
CREATE TABLE "property_assignments" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"property_id" uuid NOT NULL,
	"member_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by_user_id" uuid
);
--> statement-breakpoint
CREATE TABLE "property_units" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"property_id" uuid NOT NULL,
	"name" text NOT NULL,
	"floor" text,
	"configuration" text,
	"area" numeric(10, 2),
	"area_unit" "area_unit",
	"furnishing" "furnishing" DEFAULT 'unfurnished' NOT NULL,
	"expected_rent_paise" bigint,
	"default_deposit_paise" bigint,
	"currency" text DEFAULT 'INR' NOT NULL,
	"status" "unit_status" DEFAULT 'vacant' NOT NULL,
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by_user_id" uuid,
	"updated_by_user_id" uuid,
	CONSTRAINT "property_units_org_id_uq" UNIQUE("organization_id","id"),
	CONSTRAINT "property_units_rent_chk" CHECK ("property_units"."expected_rent_paise" is null or "property_units"."expected_rent_paise" >= 0),
	CONSTRAINT "property_units_deposit_chk" CHECK ("property_units"."default_deposit_paise" is null or "property_units"."default_deposit_paise" >= 0),
	CONSTRAINT "property_units_area_chk" CHECK ("property_units"."area" is null or "property_units"."area" > 0),
	CONSTRAINT "property_units_area_unit_chk" CHECK (("property_units"."area" is null) = ("property_units"."area_unit" is null))
);
--> statement-breakpoint
CREATE TABLE "member_invitations" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"email" text,
	"phone_number" text,
	"role" text NOT NULL,
	"token_hash" text NOT NULL,
	"status" "invitation_status" DEFAULT 'pending' NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"invited_by_user_id" uuid NOT NULL,
	"accepted_by_user_id" uuid,
	"accepted_at" timestamp with time zone,
	"revoked_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "member_invitations_contact_chk" CHECK (("member_invitations"."email" is not null) <> ("member_invitations"."phone_number" is not null)),
	CONSTRAINT "member_invitations_role_chk" CHECK ("member_invitations"."role" in ('owner','admin','property_manager','accountant'))
);
--> statement-breakpoint
ALTER TABLE "properties" ADD CONSTRAINT "properties_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "properties" ADD CONSTRAINT "properties_created_by_user_id_user_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "properties" ADD CONSTRAINT "properties_updated_by_user_id_user_id_fk" FOREIGN KEY ("updated_by_user_id") REFERENCES "public"."user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "property_assignments" ADD CONSTRAINT "property_assignments_created_by_user_id_user_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "property_assignments" ADD CONSTRAINT "property_assignments_property_fk" FOREIGN KEY ("organization_id","property_id") REFERENCES "public"."properties"("organization_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "property_assignments" ADD CONSTRAINT "property_assignments_member_fk" FOREIGN KEY ("organization_id","member_id") REFERENCES "public"."member"("organization_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "property_units" ADD CONSTRAINT "property_units_created_by_user_id_user_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "property_units" ADD CONSTRAINT "property_units_updated_by_user_id_user_id_fk" FOREIGN KEY ("updated_by_user_id") REFERENCES "public"."user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "property_units" ADD CONSTRAINT "property_units_property_fk" FOREIGN KEY ("organization_id","property_id") REFERENCES "public"."properties"("organization_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "member_invitations" ADD CONSTRAINT "member_invitations_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "member_invitations" ADD CONSTRAINT "member_invitations_invited_by_user_id_user_id_fk" FOREIGN KEY ("invited_by_user_id") REFERENCES "public"."user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "member_invitations" ADD CONSTRAINT "member_invitations_accepted_by_user_id_user_id_fk" FOREIGN KEY ("accepted_by_user_id") REFERENCES "public"."user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "properties_org_name_uidx" ON "properties" USING btree ("organization_id",lower("name"));--> statement-breakpoint
CREATE INDEX "properties_org_status_idx" ON "properties" USING btree ("organization_id","status");--> statement-breakpoint
CREATE INDEX "properties_org_city_idx" ON "properties" USING btree ("organization_id","city");--> statement-breakpoint
CREATE INDEX "properties_org_created_idx" ON "properties" USING btree ("organization_id","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE UNIQUE INDEX "property_assignments_member_property_uidx" ON "property_assignments" USING btree ("member_id","property_id");--> statement-breakpoint
CREATE INDEX "property_assignments_org_property_idx" ON "property_assignments" USING btree ("organization_id","property_id");--> statement-breakpoint
CREATE UNIQUE INDEX "property_units_property_name_uidx" ON "property_units" USING btree ("property_id",lower("name"));--> statement-breakpoint
CREATE INDEX "property_units_org_property_idx" ON "property_units" USING btree ("organization_id","property_id");--> statement-breakpoint
CREATE INDEX "property_units_org_status_idx" ON "property_units" USING btree ("organization_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "member_invitations_token_uidx" ON "member_invitations" USING btree ("token_hash");--> statement-breakpoint
CREATE INDEX "member_invitations_org_status_idx" ON "member_invitations" USING btree ("organization_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "member_invitations_pending_email_uidx" ON "member_invitations" USING btree ("organization_id",lower("email")) WHERE "member_invitations"."status" = 'pending' and "member_invitations"."email" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "member_invitations_pending_phone_uidx" ON "member_invitations" USING btree ("organization_id","phone_number") WHERE "member_invitations"."status" = 'pending' and "member_invitations"."phone_number" is not null;