"use client";

import { useActionState, useState } from "react";
import { ActionForm } from "@/core/ui/action-form";
import { Button } from "@/core/ui/button";
import { Switch } from "@/core/ui/switch";
import { useActionToast } from "@/core/ui/toast";
import { setClinicConsultationDefault, type SettingsActionState } from "./actions";

/**
 * Consultation fee ticked on a new appointment and invoice, or not (owner, 2026-12-11).
 * On: the booking and invoice forms open with the doctor's consultation fee ticked, for
 * clinics where nearly every visit is a consultation. Off (as before): staff tick it.
 */
export function ConsultationDefaultForm({ value }: { value: boolean }) {
  const [state, action, pending] = useActionState<SettingsActionState, FormData>(setClinicConsultationDefault, {});
  useActionToast(state, { saved: "Saved." });
  const [on, setOn] = useState(value);

  return (
    <ActionForm action={action} state={state} className="space-y-4">
      <input type="hidden" name="on" value={on ? "1" : "0"} />
      <label className="flex min-h-11 cursor-pointer items-center justify-between gap-4">
        <span>
          <span className="block text-sm font-medium">Consultation fee ticked on new appointments and invoices</span>
          <span className="block text-xs text-muted-foreground">
            {on
              ? "The doctor's consultation fee is charged unless staff untick it."
              : "Staff tick the consultation fee when the visit is a consultation."}
          </span>
        </span>
        <Switch checked={on} onCheckedChange={setOn} aria-label="Consultation fee ticked on new appointments and invoices" />
      </label>
      <p className="text-xs text-muted-foreground">
        Only where a new appointment or invoice starts; staff can still tick or untick it on
        any visit. Visits already saved are not changed.
      </p>
      <div className="flex items-center gap-3">
        <Button type="submit" size="sm" disabled={pending || on === value}>
          {pending ? "Saving…" : "Save"}
        </Button>
        {state.error ? <span className="text-sm text-destructive">{state.error}</span> : null}
      </div>
    </ActionForm>
  );
}
