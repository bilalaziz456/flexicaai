"use client";

import { ActionForm } from "@/core/ui/action-form";
import { useActionState, useState } from "react";
import { Trash2 } from "lucide-react";
import {
  deleteStaff,
  resetStaffPassword,
  setUpStaffLogin,
  updateDoctorShares,
  updateStaffProfile,
  type ClinicActionState,
  updateDoctorNotesApproval,
} from "@/app/clinic/actions";
import { SelectField } from "@/core/ui/select-field";
import { Checkbox } from "@/core/ui/checkbox";
import { Button } from "@/core/ui/button";
import { ConfirmDeleteDialog } from "@/core/ui/confirm-delete-dialog";
import { Input } from "@/core/ui/input";
import { PasswordInput } from "@/core/ui/password-input";
import { Label } from "@/core/ui/label";
import { useActionToast } from "@/core/ui/toast";
import { DoctorScheduleFields } from "@/app/clinic/doctor-schedule-fields";
import { DoctorSpecialtiesField } from "@/app/clinic/doctor-specialties-field";
import { DoctorSpecialtiesProvider } from "@/app/clinic/doctor-specialties-context";
import { type DoctorProfileDefaults } from "@/app/clinic/doctor-profile-fields";
import { DoctorIdentityAndProfile } from "@/app/clinic/national-id-field";
import type { DoctorTreatment } from "@/core/users/doctor-treatments";
import type { DoctorSpecialty } from "@/core/users/specialty-catalog";
import type { DayAvailability } from "@/core/lib/availability";
import { STAFF_PREFIXES } from "@/core/types/auth";
import { PhoneInput } from "@/core/ui/phone-input";
import { formatPhoneForDisplay } from "@/core/lib/phone";
import { syncChecked } from "@/core/ui/checkbox-sync";

/**
 * Edit a staff member in ONE save — name + username, plus (for doctors) the
 * working-hours schedule, daily cap and fee. Mirrors the create form; the other
 * staff controls (password, suspend, delete, leave) stay as separate actions.
 */
export function EditStaffForm({
  userId,
  prefix,
  fullName,
  username,
  phone,
  role,
  availability,
  dailyLimit,
  fee,
  flexibleHours,
  specialties,
  specialtyOptions,
  profile,
  degreeSuggestions,
  nationalIdCountry,
  savedNationalId,
  treatmentOptions,
  specialtyCatalog,
}: {
  userId: string;
  prefix: string | null;
  fullName: string | null;
  username: string;
  /** E.164, or null for a member added before the number was required. */
  phone: string | null;
  role: string;
  availability: DayAvailability[];
  dailyLimit: number;
  fee: number;
  flexibleHours: boolean;
  specialties: string[];
  specialtyOptions: string[];
  profile: DoctorProfileDefaults;
  degreeSuggestions: string[];
  /** The saved number's country, else the clinic's. */
  nationalIdCountry: string;
  /** "Pakistan CNIC 35202-*****67-1", or null when none is saved yet. */
  savedNationalId: string | null;
  treatmentOptions: DoctorTreatment[];
  specialtyCatalog: DoctorSpecialty[];
}) {
  const action = updateStaffProfile.bind(null, userId);
  const [state, formAction, pending] = useActionState<
    ClinicActionState,
    FormData
  >(action, {});
  // Both outcomes toast in place — the save no longer bounces to the staff list.
  // The hook keys on the state object's identity, so a second identical save still
  // announces itself rather than falling silent.
  useActionToast(state, { saved: "Team member updated.", error: true });
  const isDoctor = role === "doctor";
  const [scheduleValid, setScheduleValid] = useState(true);
  const [phoneTyped, setPhoneTyped] = useState(false);

  return (
    <ActionForm action={formAction} state={state} className="space-y-5">
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor="fullName">Full name <span className="text-destructive-text">*</span></Label>
          <div className="flex gap-2">
            <SelectField
              name="prefix"
              defaultValue={prefix ?? ""}
              options={[{ value: "", label: "Title" }, ...STAFF_PREFIXES.map((p) => ({ value: p, label: p }))]}
              ariaLabel="Title"
              className="h-8 w-24 shrink-0"
            />
            <Input
              key={`name-${fullName ?? ""}`}
              id="fullName"
              name="fullName"
              defaultValue={fullName ?? ""}
              className="flex-1"
              required
            />
          </div>
        </div>
        <div className="space-y-2">
          <Label htmlFor="username">Username <span className="text-destructive-text">*</span></Label>
          <Input
            key={`user-${username}`}
            id="username"
            name="username"
            defaultValue={username}
            autoCapitalize="none"
            spellCheck={false}
            required
          />
        </div>
        {/* Required for every role (owner, 2026-12-11); a member added before has
            none and cannot be saved until one is typed. */}
        {/* The note speaks about the SAVED record, so it goes the moment a number is
            typed rather than staying until the save (owner's report, 2026-12-11). */}
        <div className="space-y-2" onInput={(e) => {
          const t = e.target as HTMLInputElement;
          if (t.name === "phone") setPhoneTyped(t.value.trim() !== "");
        }}>
          <Label htmlFor="phone">
            Mobile number <span className="text-destructive-text">*</span>
          </Label>
          <PhoneInput
            placeholder=""
            key={`phone-${phone ?? ""}`}
            id="phone"
            name="phone"
            defaultValue={formatPhoneForDisplay(phone).replace(" ", "")}
            autoComplete="tel"
            required
          />
          {phone || phoneTyped ? null : (
            <p className="text-xs text-warning-text">No mobile number yet. Add one to save.</p>
          )}
        </div>
      </div>

      {/* Shares the chosen specialties with Treatments offered, which suggests theirs. */}
<DoctorSpecialtiesProvider initial={specialties} catalog={specialtyCatalog}>
  {isDoctor ? (
          <DoctorSpecialtiesField defaultValue={specialties} suggestions={specialtyOptions} catalog={specialtyCatalog} />
        ) : null}

        {isDoctor ? (
          // Keyed by the saved number: once a save stores a new one, the box empties
          // and shows the masked form instead of keeping the number on screen.
          <DoctorIdentityAndProfile
            key={savedNationalId ?? "none"}
            defaultCountry={nationalIdCountry}
            saved={savedNationalId}
            profile={profile}
            degreeSuggestions={degreeSuggestions}
            treatmentOptions={treatmentOptions}
            conflict={state.profileConflict}
            between={
              <DoctorScheduleFields
                folded
                defaultAvailability={availability}
                defaultLimit={dailyLimit}
                defaultFee={fee}
                defaultFlexible={flexibleHours}
                onValidChange={setScheduleValid}
              />
            }
          />
        ) : null}
</DoctorSpecialtiesProvider>

      <div className="flex items-center gap-3">
        <Button type="submit" disabled={pending || (isDoctor && !scheduleValid)}>
          {pending ? "Saving…" : "Save changes"}
        </Button>
      </div>
    </ActionForm>
  );
}

/**
 * A doctor's REVENUE-SHARE config — the cut they earn of the consultation fee and
 * of procedures, plus per-procedure rate overrides and their discount-approval
 * switch. Empty override = "use the default rate"; a typed 0 is an explicit 0%
 * (distinct from empty). Saved in one action; stays on the page with a toast.
 */
export function DoctorSharesForm({
  userId,
  consultationSharePct,
  procedureSharePct,
  discountNeedsApproval,
  procedures,
  initialOverrides,
}: {
  userId: string;
  consultationSharePct: number;
  procedureSharePct: number;
  discountNeedsApproval: boolean;
  procedures: { id: string; name: string; price: number }[];
  initialOverrides: Record<string, number>;
}) {
  const action = updateDoctorShares.bind(null, userId);
  const [state, formAction, pending] = useActionState<
    ClinicActionState,
    FormData
  >(action, {});
  useActionToast(state, { saved: "Revenue share saved.", error: true });

  const [consult, setConsult] = useState(String(consultationSharePct));
  const [defaultProc, setDefaultProc] = useState(String(procedureSharePct));
  const [needsApproval, setNeedsApproval] = useState(discountNeedsApproval);
  // Per-procedure override as a STRING so empty ("inherit default") stays distinct
  // from "0" (explicit 0%). Only non-empty entries submit an `override` field.
  const [overrides, setOverrides] = useState<Map<string, string>>(() => {
    const m = new Map<string, string>();
    for (const [id, pct] of Object.entries(initialOverrides)) m.set(id, String(pct));
    return m;
  });
  const setOverride = (id: string, v: string) =>
    setOverrides((prev) => {
      const next = new Map(prev);
      const clean = v.replace(/[^\d]/g, "");
      if (clean === "") next.delete(id);
      else next.set(id, String(Math.min(100, Number(clean))));
      return next;
    });

  const pctField =
    "h-8 w-20 rounded-lg border border-input bg-[var(--input-bg)] px-2.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50";

  return (
    <ActionForm action={formAction} state={state} className="space-y-5">
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor="consultationSharePct">Consultation share (%)</Label>
          <input
            id="consultationSharePct"
            name="consultationSharePct"
            type="number"
            inputMode="numeric"
            min={0}
            max={100}
            value={consult}
            onChange={(e) => setConsult(e.target.value.replace(/[^\d]/g, ""))}
            className={pctField}
          />
          <p className="text-xs text-muted-foreground">
            The doctor&apos;s cut of their consultation fee.
          </p>
        </div>
        <div className="space-y-2">
          <Label htmlFor="procedureSharePct">Default procedure share (%)</Label>
          <input
            id="procedureSharePct"
            name="procedureSharePct"
            type="number"
            inputMode="numeric"
            min={0}
            max={100}
            value={defaultProc}
            onChange={(e) => setDefaultProc(e.target.value.replace(/[^\d]/g, ""))}
            className={pctField}
          />
          <p className="text-xs text-muted-foreground">
            Applied to any procedure without a specific rate below.
          </p>
        </div>
      </div>

      {procedures.length > 0 ? (
        <div className="space-y-2 border-t pt-4">
          <p className="text-sm font-medium">Per-procedure rates</p>
          <p className="text-xs text-muted-foreground">
            Leave blank to use the default ({defaultProc || 0}%). Enter 0 for an
            explicit 0% (all to the clinic).
          </p>
          <ul className="divide-y divide-border/60 rounded-lg border border-border/60">
            {procedures.map((p) => {
              const v = overrides.get(p.id) ?? "";
              return (
                <li
                  key={p.id}
                  className="flex items-center justify-between gap-3 px-3 py-2 text-sm"
                >
                  <span className="min-w-0 truncate font-medium">{p.name}</span>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="number"
                      inputMode="numeric"
                      min={0}
                      max={100}
                      value={v}
                      onChange={(e) => setOverride(p.id, e.target.value)}
                      placeholder={`${defaultProc || 0}`}
                      aria-label={`${p.name} share percent`}
                      className={pctField}
                    />
                    <span className="text-muted-foreground">%</span>
                  </div>
                </li>
              );
            })}
          </ul>
          {/* Only non-empty overrides submit (empty = inherit the default). */}
          {[...overrides.entries()].map(([id, pct]) => (
            <input key={id} type="hidden" name="override" value={`${id}:${pct}`} />
          ))}
        </div>
      ) : null}

      <div className="space-y-2 border-t pt-4">
        <input type="hidden" name="discountNeedsApproval" value={needsApproval ? "on" : ""} />
        <label className="flex min-h-6 items-center gap-2 text-sm">
          <Checkbox
            checked={needsApproval}
            ref={syncChecked(needsApproval)}
            onCheckedChange={setNeedsApproval} />
          Discounts taken from this doctor&apos;s share need their approval
        </label>
        <p className="text-xs text-muted-foreground">
          When on, a discount that reduces this doctor&apos;s earnings waits for their
          approval before it applies. The doctor can also change this themselves.
        </p>
      </div>

      <div className="flex items-center gap-3">
        <Button type="submit" disabled={pending}>
          {pending ? "Saving…" : "Save revenue share"}
        </Button>
      </div>
    </ActionForm>
  );
}

/**
 * A member with NO login yet (an imported doctor, owner 2026-12-12): the clinic admin
 * gives them a username and a temporary password in one save.
 */
export function SetUpLoginForm({ userId, suggestedUsername }: { userId: string; suggestedUsername: string }) {
  const action = setUpStaffLogin.bind(null, userId);
  const [state, formAction, pending] = useActionState<ClinicActionState, FormData>(action, {});
  return (
    <ActionForm action={formAction} state={state} className="space-y-3">
      <div className="flex flex-wrap items-end gap-3">
        <div className="space-y-1">
          <Label htmlFor="setup-username" className="text-xs">Username</Label>
          <Input id="setup-username" name="username" defaultValue={suggestedUsername} autoComplete="off" required minLength={3} maxLength={32} className="w-64 touch:w-full" />
        </div>
        <div className="space-y-1">
          <Label htmlFor="setup-password" className="text-xs">Temporary password</Label>
          <PasswordInput id="setup-password" name="password" defaultVisible placeholder="At least 8 characters" className="w-64 touch:w-full" required />
        </div>
        <Button type="submit" disabled={pending}>
          {pending ? "Saving…" : "Set up login"}
        </Button>
      </div>
      {state.error ? (
        <p className="text-sm text-destructive" role="alert">{state.error}</p>
      ) : null}
    </ActionForm>
  );
}

/** Reset the staff member's password to a new temporary one. */
export function ResetPasswordForm({ userId }: { userId: string }) {
  const action = resetStaffPassword.bind(null, userId);
  const [state, formAction, pending] = useActionState<
    ClinicActionState,
    FormData
  >(action, {});

  return (
    <ActionForm action={formAction} state={state} className="space-y-3">
      <div className="flex flex-wrap items-end gap-3">
        <div className="space-y-1">
          <Label htmlFor="new-temp-password" className="text-xs">
            New temporary password
          </Label>
          <PasswordInput
            id="new-temp-password"
            name="password"
            defaultVisible
            placeholder="At least 8 characters"
            className="w-64"
            required
          />
        </div>
        <Button type="submit" variant="outline" disabled={pending}>
          {pending ? "Setting…" : "Reset password"}
        </Button>
      </div>
      {state.saved ? (
        <p className="text-sm text-success-text" role="status">
          Temporary password set. They must change it at next login.
        </p>
      ) : null}
      {state.error ? (
        <p className="text-sm text-destructive" role="alert">
          {state.error}
        </p>
      ) : null}
    </ActionForm>
  );
}

/** Delete the staff member (step-up password), then return to the list. */
/**
 * `openDrafts` is the count of unapproved notes this person dictated. Deleting them
 * ends their login, and a draft can only ever be reopened by its author (ADR-007) —
 * so those notes become unreachable by everyone, including the admin doing this. The
 * admin cannot be expected to infer that, hence the count is stated before they
 * confirm rather than discovered when a patient's record turns out to be missing one.
 */
export function DeleteStaffButton({
  userId,
  label,
  openDrafts = 0,
}: {
  userId: string;
  label: string;
  openDrafts?: number;
}) {
  return (
    <ConfirmDeleteDialog
      triggerLabel="Delete team member"
      triggerVariant="destructive"
      triggerIcon={<Trash2 className="size-4" aria-hidden="true" />}
      title="Delete team member"
      description={`Permanently delete ${label}. Their sessions end immediately; visit history is kept.`}
      warning={
        openDrafts > 0
          ? `${label} has ${openDrafts} unapproved ${openDrafts === 1 ? "note" : "notes"}. Only the clinician who dictated a note can approve it, so deleting this account leaves ${openDrafts === 1 ? "it" : "them"} unreachable — ${openDrafts === 1 ? "it" : "they"} will not reach the patient's record, and will not appear in Trash. Have ${label} review ${openDrafts === 1 ? "it" : "them"} first, or suspend the account instead (that is reversible).`
          : undefined
      }
      onConfirm={(password) => deleteStaff(userId, password)}
    />
  );
}

/**
 * Whether notes others write for this doctor's patients wait for this doctor's
 * approval (owner, 2026-11-14). On by default; the clinic admin turns it off for a
 * doctor who does not want to check them.
 */
export function NotesApprovalForm({ userId, notesNeedApproval }: { userId: string; notesNeedApproval: boolean }) {
  const action = updateDoctorNotesApproval.bind(null, userId);
  const [state, formAction, pending] = useActionState<ClinicActionState, FormData>(action, {});
  useActionToast(state, { saved: "Saved.", error: true });
  const [needs, setNeeds] = useState(notesNeedApproval);
  return (
    <ActionForm action={formAction} state={state} className="space-y-3">
      <input type="hidden" name="notesNeedApproval" value={needs ? "on" : ""} />
      <label className="flex min-h-6 items-center gap-2 text-sm">
        <Checkbox checked={needs} ref={syncChecked(needs)} onCheckedChange={setNeeds} />
        Notes written by others for this doctor&apos;s patients need their approval
      </label>
      <p className="text-xs text-muted-foreground">
        When on, a note another doctor, the clinic admin or anyone else writes for this
        doctor&apos;s appointment waits for this doctor to approve it. Its prescription and
        recall wait too. When off, it is saved straight away, signed by whoever wrote it.
      </p>
      <Button type="submit" disabled={pending}>
        {pending ? "Saving…" : "Save"}
      </Button>
    </ActionForm>
  );
}
