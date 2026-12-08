ALTER TABLE "clinics" ADD COLUMN "show_in_patient_app" boolean DEFAULT false NOT NULL;--> statement-breakpoint
-- The new `patient_app` permission (view/edit): a clinic whose capabilities are
-- restricted (NULL = everything allowed) keeps it wherever it already lets someone
-- edit the team, which is who decided "Show in the patient app" until now.
UPDATE "clinics" SET "capabilities" = array_append("capabilities", 'patient_app:view') WHERE "capabilities" IS NOT NULL AND 'staff:edit' = ANY("capabilities") AND NOT ('patient_app:view' = ANY("capabilities"));--> statement-breakpoint
UPDATE "clinics" SET "capabilities" = array_append("capabilities", 'patient_app:edit') WHERE "capabilities" IS NOT NULL AND 'staff:edit' = ANY("capabilities") AND NOT ('patient_app:edit' = ANY("capabilities"));
