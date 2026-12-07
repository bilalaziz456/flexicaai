ALTER TABLE "users" ADD COLUMN "treatments" text[] DEFAULT '{}'::text[] NOT NULL;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "treatment_extras" text[] DEFAULT '{}'::text[] NOT NULL;