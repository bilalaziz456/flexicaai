-- Whether a NEW appointment or invoice opens with the doctor's consultation fee ticked
-- (owner, 2026-12-11). Off for every clinic, as before; the clinic admin turns it on in
-- Settings. Only a starting choice: saved visits keep their own charge_consultation.
ALTER TABLE "clinics" ADD COLUMN "charge_consultation_by_default" boolean DEFAULT false NOT NULL;