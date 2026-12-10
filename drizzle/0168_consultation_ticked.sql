-- Whether a NEW appointment, and separately a NEW invoice, open with the doctor's
-- consultation fee ticked (owner, 2026-12-11). Off for every clinic, as before; the
-- clinic admin turns each on in Settings. Only a starting choice: saved visits keep
-- their own charge_consultation.
ALTER TABLE "clinics" ADD COLUMN "consultation_ticked_on_appointment" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "clinics" ADD COLUMN "consultation_ticked_on_invoice" boolean DEFAULT false NOT NULL;