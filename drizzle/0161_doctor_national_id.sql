ALTER TABLE "users" ADD COLUMN "national_id_country" text;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "national_id_hash" text;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "national_id_masked" text;--> statement-breakpoint
CREATE UNIQUE INDEX "users_clinic_national_id_unique" ON "users" USING btree ("clinic_id","national_id_hash") WHERE "users"."deleted_at" is null and "users"."national_id_hash" is not null;--> statement-breakpoint
CREATE INDEX "users_national_id_idx" ON "users" USING btree ("national_id_hash") WHERE "users"."national_id_hash" is not null;