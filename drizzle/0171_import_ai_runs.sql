-- AI-prepared import files (owner, 2026-12-13): one row per upload the AI turns into
-- import templates. Writes no clinic data; see core/admin/import/ai-prepare.ts.
CREATE TABLE "import_ai_run_statuses" (
	"id" integer PRIMARY KEY NOT NULL,
	"code" text NOT NULL,
	"label" text NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	CONSTRAINT "import_ai_run_statuses_code_unique" UNIQUE("code")
);
--> statement-breakpoint
INSERT INTO "import_ai_run_statuses" ("id", "code", "label", "sort_order") VALUES
	(1, 'queued', 'Waiting', 1),
	(2, 'running', 'Reading the files', 2),
	(3, 'done', 'Ready', 3),
	(4, 'failed', 'Failed', 4)
ON CONFLICT DO NOTHING;
--> statement-breakpoint
CREATE TABLE "import_ai_runs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"clinic_id" uuid NOT NULL,
	"status" integer NOT NULL,
	"files" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"outputs" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"clinic_details" jsonb,
	"notes" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"error" text,
	"input_tokens" integer DEFAULT 0 NOT NULL,
	"output_tokens" integer DEFAULT 0 NOT NULL,
	"created_by" uuid,
	"created_by_name" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"started_at" timestamp with time zone,
	"finished_at" timestamp with time zone,
	"deleted_at" timestamp with time zone,
	"deleted_by" uuid,
	"delete_group" uuid,
	"deleted_by_cascade" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
ALTER TABLE "import_ai_runs" ADD CONSTRAINT "import_ai_runs_clinic_id_clinics_id_fk" FOREIGN KEY ("clinic_id") REFERENCES "public"."clinics"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "import_ai_runs" ADD CONSTRAINT "import_ai_runs_status_import_ai_run_statuses_id_fk" FOREIGN KEY ("status") REFERENCES "public"."import_ai_run_statuses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "import_ai_runs_clinic_idx" ON "import_ai_runs" USING btree ("clinic_id","created_at");