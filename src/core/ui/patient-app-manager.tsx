"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { Switch } from "@/core/ui/switch";
import { toast } from "@/core/ui/toast";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/core/ui/card";
import { displayStaffName } from "@/core/types/auth";
import type { PatientAppListing } from "@/core/clinics/patient-app";

type Result = { ok: true } | { error: string };

/**
 * Who this clinic shows in the FlexicaAI patient app (owner, 2026-12-09): the clinic's
 * own switch, then each doctor's, noting what a doctor's profile lacks (shown anyway —
 * the app displays what is there). One component for both sides — the clinic's Patient app page and the
 * clinic's page in /admin — each handing in its own actions, which re-check who may.
 *
 * A doctor is listed only when the clinic is too; the rows say so rather than hiding
 * the doctors' switches, so the clinic can get them ready before going live.
 */
export function PatientAppManager({
  clinicName,
  listing,
  canEdit,
  doctorHref,
  setClinic,
  setDoctor,
}: {
  clinicName: string;
  listing: PatientAppListing;
  canEdit: boolean;
  /** A doctor's name links to this + their id (their staff record), or no link when null. */
  doctorHref: string | null;
  setClinic: (shown: boolean) => Promise<Result>;
  setDoctor: (doctorId: string, shown: boolean) => Promise<Result>;
}) {
  const [clinicShown, setClinicShown] = useState(listing.clinicShown);
  const [shown, setShown] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(listing.doctors.map((d) => [d.id, d.shown])),
  );
  const [pending, startTransition] = useTransition();

  const toggleClinic = (next: boolean) => {
    setClinicShown(next);
    startTransition(async () => {
      const r = await setClinic(next);
      if ("error" in r) {
        setClinicShown(!next);
        toast.error(r.error);
        return;
      }
      toast.success(next ? `${clinicName} is shown in the patient app.` : `${clinicName} is hidden from the patient app.`);
    });
  };

  const toggleDoctor = (id: string, name: string, next: boolean) => {
    setShown((s) => ({ ...s, [id]: next }));
    startTransition(async () => {
      const r = await setDoctor(id, next);
      if ("error" in r) {
        setShown((s) => ({ ...s, [id]: !next }));
        toast.error(r.error);
        return;
      }
      toast.success(next ? `${name} is shown in the patient app.` : `${name} is hidden from the patient app.`);
    });
  };

  const listed = listing.doctors.filter((d) => shown[d.id]).length;

  return (
    <Card>
      <CardHeader>
        <CardTitle>Patient app</CardTitle>
        <CardDescription>
          Whether patients can find this clinic and its doctors in the FlexicaAI patient app. A doctor
          appears only when the clinic does, with whatever their profile has.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        <div className="well flex items-start justify-between gap-4 rounded-lg border p-3">
          <div className="min-w-0">
            <p className="text-sm font-medium">Show {clinicName} in the app</p>
            <p className="text-xs text-muted-foreground">
              {clinicShown
                ? `Shown, with ${listed} doctor${listed === 1 ? "" : "s"}.`
                : "Hidden. Nobody at this clinic appears in the app until this is on."}
            </p>
          </div>
          <Switch
            checked={clinicShown}
            onCheckedChange={toggleClinic}
            disabled={!canEdit || pending}
            aria-label={`Show ${clinicName} in the patient app`}
            className="mt-0.5"
          />
        </div>

        <div>
          <p className="mb-2 text-sm font-medium">Doctors</p>
          {listing.doctors.length === 0 ? (
            <p className="text-sm text-muted-foreground">No active doctors yet. Add one under Team.</p>
          ) : (
            <ul className="divide-y rounded-lg border">
              {listing.doctors.map((d) => {
                const name = displayStaffName(d.prefix, d.fullName, d.username);
                const on = Boolean(shown[d.id]);
                return (
                  <li key={d.id} className="flex items-start justify-between gap-4 p-3">
                    <div className="min-w-0">
                      <p className="text-sm font-medium">
                        {doctorHref ? (
                          <Link href={`${doctorHref}${d.id}`} className="hover:underline">
                            {name}
                          </Link>
                        ) : (
                          name
                        )}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {on
                          ? clinicShown
                            ? "Shown"
                            : "On — appears once the clinic is shown."
                          : "Hidden"}
                        {d.specialties.length > 0 ? ` · ${d.specialties.join(", ")}` : ""}
                      </p>
                      {/* Not a block (owner, 2026-12-09): the app shows what the
                          profile has, so this only says what it will be missing. */}
                      {d.missing.length > 0 ? (
                        <p className="text-xs text-warning-text">Profile is missing {d.missing.join(", ")}.</p>
                      ) : null}
                    </div>
                    <Switch
                      checked={on}
                      onCheckedChange={(next) => toggleDoctor(d.id, name, next)}
                      disabled={!canEdit || pending}
                      aria-label={`Show ${name} in the patient app`}
                      className="mt-0.5"
                    />
                  </li>
                );
              })}
            </ul>
          )}
        </div>
        {!canEdit ? (
          <p className="text-xs text-muted-foreground">You can see these settings but not change them.</p>
        ) : null}
      </CardContent>
    </Card>
  );
}
