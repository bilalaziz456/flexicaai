ALTER TABLE "ai_usage" ADD COLUMN "import_run_id" uuid;--> statement-breakpoint
CREATE INDEX "ai_usage_import_run_idx" ON "ai_usage" USING btree ("import_run_id") WHERE "ai_usage"."import_run_id" is not null;--> statement-breakpoint
-- Calls made before this column existed: the AI file preparation recorded a Claude
-- row with no visit while its run was going. Tie them to that run.
UPDATE "ai_usage" u SET "import_run_id" = r."id"
FROM "import_ai_runs" r
WHERE u."import_run_id" IS NULL
  AND u."visit_id" IS NULL
  AND u."clinic_id" = r."clinic_id"
  AND u."provider" = (SELECT "id" FROM "ai_providers" WHERE "code" = 'claude')
  AND r."started_at" IS NOT NULL
  AND u."occurred_at" BETWEEN r."started_at" AND coalesce(r."finished_at", r."started_at" + interval '30 minutes') + interval '1 minute';
--> statement-breakpoint
-- ADMIN ACL backfill (ADR-033): a new resource would demote every FULL admin (one
-- holding all 44 permissions before it) to "custom", so they get it too.
UPDATE "users" u SET "permissions" = u."permissions" || ARRAY['ai_import_cost:view']
WHERE u."permissions" IS NOT NULL
  AND u."role" = (SELECT "id" FROM "user_roles" WHERE "code" = 'super_admin')
  AND NOT (u."permissions" @> ARRAY['ai_import_cost:view'])
  AND u."permissions" @> ARRAY[
    'clinics:view','clinics:create','clinics:edit','clinics:delete','import:create','billing:view','billing:create','billing:edit','billing:delete','announcements:view','announcements:create','announcements:edit','announcements:delete','account:view','account:edit','team:view','team:create','team:edit','team:delete','impersonate:view','metrics:view','revenue:view','pnl:view','serving_cost:view','serving_cost:edit','expenses:view','expenses:create','expenses:edit','expenses:delete','sub_invoices:view','sub_invoices:create','sub_invoices:edit','sub_invoices:delete','fees:view','fees:create','fees:delete','purge:delete','medicines:view','medicines:create','medicines:edit','medicines:delete','doctors:view','doctors:edit','patients:view'
  ]::text[];
