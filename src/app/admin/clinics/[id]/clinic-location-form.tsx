"use client";

import { useActionState, useState } from "react";
import { MapPin } from "lucide-react";
import { ActionForm } from "@/core/ui/action-form";
import { Button } from "@/core/ui/button";
import { ActionToast, Toast } from "@/core/ui/toast";
import { updateClinicLocation, type AdminActionState } from "@/app/admin/actions";
import { clinicLocation, formatCoordinates, pinUrl } from "@/core/clinics/location";
import { ClinicLocationInput } from "@/app/admin/clinics/location-input";

/**
 * The clinic's pin on the map (owner, 2026-12-04), on the clinic page. Required: Save
 * stays off until a valid pair is typed, and a pin can be corrected but not removed.
 */
export function ClinicLocationForm({
  clinicId,
  latitude,
  longitude,
  readOnly,
}: {
  clinicId: string;
  latitude: number | null;
  longitude: number | null;
  readOnly?: boolean;
}) {
  const saved = clinicLocation(latitude, longitude);
  const action = updateClinicLocation.bind(null, clinicId);
  const [state, formAction, pending] = useActionState<AdminActionState, FormData>(action, {});
  const [valid, setValid] = useState(saved !== null);

  if (readOnly) {
    return saved ? (
      <a href={pinUrl(saved)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 text-sm text-primary underline-offset-4 hover:underline">
        <MapPin className="size-4" aria-hidden /> {formatCoordinates(saved)}
      </a>
    ) : (
      <p className="text-sm text-destructive">No map location set — required.</p>
    );
  }

  return (
    <ActionForm action={formAction} state={state} resetWhen={() => false} className="space-y-3">
      <ClinicLocationInput defaultValue={saved ? formatCoordinates(saved) : ""} onValidChange={setValid} />
      <div className="flex items-center gap-3">
        <Button type="submit" size="sm" variant="outline" disabled={pending || !valid}>
          {pending ? "Saving…" : "Save location"}
        </Button>
        {state.error ? <span className="text-sm text-destructive">{state.error}</span> : null}
      </div>
      <ActionToast state={state} saved="Map location saved." />
      <Toast message={state.error ?? null} variant="error" token={state.error ?? ""} />
    </ActionForm>
  );
}
