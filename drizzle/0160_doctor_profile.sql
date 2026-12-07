ALTER TABLE "users" ADD COLUMN "qualifications" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "practising_since_year" integer;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "practising_since_month" integer;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "registration_body" text;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "registration_number" text;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "about" text;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "languages" text[] DEFAULT '{}'::text[] NOT NULL;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "show_in_patient_app" boolean DEFAULT false NOT NULL;