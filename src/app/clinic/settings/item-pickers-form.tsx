"use client";

import { useActionState, useState } from "react";
import { ActionForm } from "@/core/ui/action-form";
import { Button } from "@/core/ui/button";
import { Switch } from "@/core/ui/switch";
import { useActionToast } from "@/core/ui/toast";
import type { ItemPickerKey, ItemPickers } from "@/core/users/item-pickers";
import { setMyItemPickers, type SettingsActionState } from "./actions";

const ROWS: { key: ItemPickerKey; group: "Appointments" | "Invoices"; title: string; noun: string }[] = [
  { key: "appointmentProcedures", group: "Appointments", title: "Procedures", noun: "procedure" },
  { key: "appointmentServices", group: "Appointments", title: "Services", noun: "service" },
  { key: "invoiceProcedures", group: "Invoices", title: "Procedures", noun: "procedure" },
  { key: "invoiceServices", group: "Invoices", title: "Services", noun: "service" },
];

/**
 * Search box or tick boxes — four switches, the person's own (owner, 2026-12-14). On:
 * a search box (type, ↓ and Enter). Off: a tick box for every item, as before. Only the
 * rows this person can use are shown (`keys`).
 */
export function ItemPickersForm({ value, keys }: { value: ItemPickers; keys: ItemPickerKey[] }) {
  const [state, action, pending] = useActionState<SettingsActionState, FormData>(setMyItemPickers, {});
  useActionToast(state, { saved: "Saved." });
  const [picks, setPicks] = useState<ItemPickers>(value);
  const rows = ROWS.filter((r) => keys.includes(r.key));
  const changed = rows.some((r) => picks[r.key] !== value[r.key]);
  const groups = (["Appointments", "Invoices"] as const).filter((g) => rows.some((r) => r.group === g));

  return (
    <ActionForm action={action} state={state} className="space-y-4">
      {rows.map((r) => (
        <input key={r.key} type="hidden" name={r.key} value={picks[r.key]} />
      ))}
      {groups.map((g) => (
        <div key={g} className="space-y-1">
          <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{g}</p>
          {rows
            .filter((r) => r.group === g)
            .map((r) => {
              const on = picks[r.key] === "search";
              return (
                <label key={r.key} className="flex min-h-11 cursor-pointer items-center justify-between gap-4">
                  <span>
                    <span className="block text-sm font-medium">{r.title}: search box</span>
                    <span className="block text-xs text-muted-foreground">
                      {on
                        ? `Type the ${r.noun}'s name, ↓ and Enter to add it.`
                        : `Off: a tick box for every ${r.noun}, as before.`}
                    </span>
                  </span>
                  <Switch
                    checked={on}
                    onCheckedChange={(v) => setPicks((p) => ({ ...p, [r.key]: v ? "search" : "ticks" }))}
                    aria-label={`${g}: ${r.title.toLowerCase()} search box`}
                  />
                </label>
              );
            })}
        </div>
      ))}
      <p className="text-xs text-muted-foreground">Only for you — everyone else keeps their own choice.</p>
      <div className="flex items-center gap-3">
        <Button type="submit" size="sm" disabled={pending || !changed} className="touch:h-11">
          {pending ? "Saving…" : "Save"}
        </Button>
        {state.error ? <span className="text-sm text-destructive">{state.error}</span> : null}
      </div>
    </ActionForm>
  );
}
