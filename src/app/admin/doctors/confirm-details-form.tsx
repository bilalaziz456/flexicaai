"use client";

import { useActionState } from "react";
import Link from "next/link";
import { ActionForm } from "@/core/ui/action-form";
import { Button } from "@/core/ui/button";
import { useActionToast } from "@/core/ui/toast";
import { FACT_LABELS, type FactField } from "@/core/users/doctor-profile-match";
import { confirmDoctorDetailsAction, type ConfirmDetailsState } from "./actions";

export type ConfirmCopy = {
  userId: string;
  clinicId: string;
  clinicName: string;
  managed: boolean;
  updatedLabel: string;
  values: Partial<Record<FactField, string>>;
};

/**
 * One doctor's details at each of their clinics, side by side (owner, 2026-12-10):
 * a column per clinic (newest first), a row per detail the clinics disagree on. With
 * `doctors:edit` each row is a choice — the newest filled-in value is ticked — and
 * "Save for all clinics" writes the chosen values to every clinic's copy, so every
 * clinic and the patient app show the same.
 */
export function ConfirmDetailsForm({
  groupId,
  fields,
  copies,
  canEdit,
}: {
  groupId: string;
  fields: FactField[];
  copies: ConfirmCopy[];
  canEdit: boolean;
}) {
  const [state, formAction, pending] = useActionState<ConfirmDetailsState, FormData>(
    confirmDoctorDetailsAction.bind(null, groupId),
    {},
  );
  useActionToast(state, { saved: "Details saved for every clinic.", error: true });

  // The newest copy that HAS the value — the one patients see today.
  const defaultPick = (f: FactField) => copies.find((c) => c.values[f])?.userId ?? copies[0].userId;

  return (
    <ActionForm action={formAction} state={state} className="space-y-3">
      <div className="overflow-x-auto rounded-lg border">
        <table className="w-full min-w-[36rem] text-sm">
          <thead>
            <tr className="border-b text-left">
              <th className="w-36 p-3 text-xs font-medium uppercase text-muted-foreground">Detail</th>
              {copies.map((c, i) => (
                <th key={c.userId} className="p-3 align-bottom font-medium">
                  {c.managed ? (
                    <Link href={`/admin/clinics/${c.clinicId}`} className="hover:underline">
                      {c.clinicName}
                    </Link>
                  ) : (
                    "Another clinic"
                  )}
                  <span className="block text-xs font-normal text-muted-foreground">
                    {i === 0 ? "Newest · " : ""}saved {c.updatedLabel}
                  </span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y">
            {fields.map((f) => (
              <tr key={f}>
                <th scope="row" className="p-3 text-left align-top font-normal text-muted-foreground">
                  {FACT_LABELS[f]}
                </th>
                {copies.map((c) => {
                  const value = c.values[f] ?? "";
                  return (
                    <td key={c.userId} className="p-3 align-top">
                      {canEdit && value ? (
                        <label className="flex cursor-pointer items-start gap-2">
                          <input
                            type="radio"
                            name={`pick:${f}`}
                            value={c.userId}
                            defaultChecked={defaultPick(f) === c.userId}
                            className="mt-1 accent-[var(--primary)]"
                          />
                          <span>{value}</span>
                        </label>
                      ) : (
                        <span className={value ? "" : "text-muted-foreground"}>{value || "Not filled in"}</span>
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {canEdit ? (
        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" disabled={pending}>
            {pending ? "Saving…" : `Save for all ${copies.length} clinics`}
          </Button>
          <p className="text-xs text-muted-foreground">
            The ticked value of each detail is saved at every clinic, and patients see it.
          </p>
        </div>
      ) : null}
    </ActionForm>
  );
}
