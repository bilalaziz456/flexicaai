"use client";

import { useActionState, useState } from "react";
import { ActionForm } from "@/core/ui/action-form";
import { Button } from "@/core/ui/button";
import { Switch } from "@/core/ui/switch";
import { useActionToast } from "@/core/ui/toast";
import { setClinicConsultationDefault, type SettingsActionState } from "./actions";

type Ticked = { appointment: boolean; invoice: boolean };

/**
 * Consultation fee ticked on a new appointment, and on a new invoice — two switches
 * (owner, 2026-12-11). On: that form opens with the doctor's consultation fee ticked.
 * Off (as before): staff tick it.
 */
export function ConsultationDefaultForm({ value }: { value: Ticked }) {
  const [state, action, pending] = useActionState<SettingsActionState, FormData>(setClinicConsultationDefault, {});
  useActionToast(state, { saved: "Saved." });
  const [ticked, setTicked] = useState<Ticked>(value);
  const changed = ticked.appointment !== value.appointment || ticked.invoice !== value.invoice;

  const row = (key: keyof Ticked, title: string) => (
    <label className="flex min-h-11 cursor-pointer items-center justify-between gap-4">
      <span>
        <span className="block text-sm font-medium">{title}</span>
        <span className="block text-xs text-muted-foreground">
          {ticked[key]
            ? "Starts with the consultation fee ticked; staff can untick it."
            : "Starts unticked; staff tick it when the visit is a consultation."}
        </span>
      </span>
      <Switch
        checked={ticked[key]}
        onCheckedChange={(on) => setTicked((t) => ({ ...t, [key]: on }))}
        aria-label={`Consultation fee ticked on ${title.toLowerCase()}`}
      />
    </label>
  );

  return (
    <ActionForm action={action} state={state} className="space-y-3">
      <input type="hidden" name="appointment" value={ticked.appointment ? "1" : "0"} />
      <input type="hidden" name="invoice" value={ticked.invoice ? "1" : "0"} />
      {row("appointment", "New appointments")}
      {row("invoice", "New invoices")}
      <p className="text-xs text-muted-foreground">
        Only where a new appointment or invoice starts; staff can still tick or untick it on
        any visit. Visits already saved are not changed.
      </p>
      <div className="flex items-center gap-3">
        <Button type="submit" size="sm" disabled={pending || !changed}>
          {pending ? "Saving…" : "Save"}
        </Button>
        {state.error ? <span className="text-sm text-destructive">{state.error}</span> : null}
      </div>
    </ActionForm>
  );
}
