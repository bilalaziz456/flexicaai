ALTER TABLE "clinics" ADD COLUMN "latitude" double precision;--> statement-breakpoint
ALTER TABLE "clinics" ADD COLUMN "longitude" double precision;--> statement-breakpoint
ALTER TABLE "clinics" ADD CONSTRAINT "clinics_location_pair" CHECK (("clinics"."latitude" is null and "clinics"."longitude" is null) or ("clinics"."latitude" between -90 and 90 and "clinics"."longitude" between -180 and 180));