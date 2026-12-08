CREATE TABLE "otp_send_attempts" (
	"id" uuid PRIMARY KEY NOT NULL,
	"phone_hash" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "otp_send_attempts_phone_created_idx" ON "otp_send_attempts" USING btree ("phone_hash","created_at" DESC NULLS LAST);