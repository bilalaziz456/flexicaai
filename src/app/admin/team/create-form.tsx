"use client";

import { ActionForm } from "@/core/ui/action-form";
import { useActionState, useState } from "react";
import { PermissionMatrix } from "@/core/ui/permission-matrix";
import { ADMIN_RESOURCES, ADMIN_SUBROLE_PRESETS, type AssignableSubRole } from "@/core/auth/admin-permissions";
import { createSuperAdminAction, type TeamActionState } from "./actions";
import { SelectField } from "@/core/ui/select-field";
import { Button } from "@/core/ui/button";
import { Input } from "@/core/ui/input";
import { Label } from "@/core/ui/label";
import { PasswordInput } from "@/core/ui/password-input";
import { PhoneInput } from "@/core/ui/phone-input";
import { useActionToast } from "@/core/ui/toast";
import { StickyActionBar } from "@/core/ui/action-bar";


export function CreateSuperAdminForm() {
  const [state, action, pending] = useActionState<TeamActionState, FormData>(
    createSuperAdminAction,
    {},
  );
  // Permissions start from the sub-role's preset and follow it when it changes; they
  // can be adjusted before the member is added (owner, 2026-12-10) — Doctor details
  // and every other capability, without a trip to the member's page afterwards.
  const [subRole, setSubRole] = useState<AssignableSubRole>("support");
  const [granted, setGranted] = useState<Set<string>>(() => new Set(ADMIN_SUBROLE_PRESETS.support));
  // ActionForm clears the fields once the state says saved.
  useActionToast(state, { saved: "Team member added." });

  return (
    <ActionForm action={action} state={state} className="space-y-3">
      <div className="grid gap-3 desk:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor="fullName">Full name</Label>
          <Input id="fullName" name="fullName" required />
        </div>
        <div className="space-y-2">
          <Label htmlFor="username">Username</Label>
          <Input id="username" name="username" autoCapitalize="none" spellCheck={false} required />
        </div>
        <div className="space-y-2">
          <Label htmlFor="phone">Contact number</Label>
          {/* Keyed on `state.saved` so the field clears with the rest of the form: a
              controlled input keeps its React value through a native form.reset(),
              and remounting is what actually empties it. This matches the latching
              reset the other fields already get rather than introducing a second
              behaviour alongside it. */}
          <PhoneInput key={String(state.saved)} id="phone" name="phone" required />
          <p className="text-xs text-muted-foreground">Shown to the clinics they manage.</p>
        </div>
        <div className="space-y-2">
          <Label htmlFor="password">Temporary password</Label>
          <PasswordInput id="password" name="password" autoComplete="new-password" required />
        </div>
        <div className="space-y-2">
          <Label htmlFor="subRole">Sub-role</Label>
          <SelectField
            id="subRole"
            name="subRole"
            value={subRole}
            onValueChange={(v: AssignableSubRole) => {
              setSubRole(v);
              setGranted(new Set(ADMIN_SUBROLE_PRESETS[v]));
            }}
            options={[{ value: "super_admin", label: "Super admin: full access" }, { value: "support", label: "Support: clinics, impersonate, announcements" }, { value: "sales", label: "Sales: add & manage clinics" }, { value: "billing", label: "Billing: record payments" }]}
            ariaLabel="subRole"
            className="w-full"
          />
        </div>
      </div>
      <div className="space-y-2">
        <Label>Permissions</Label>
        <p className="text-xs text-muted-foreground">
          Starts from the sub-role. Tick or untick to adjust; View is required for the others.
        </p>
        <input type="hidden" name="permsFromGrid" value="1" />
        <PermissionMatrix resources={ADMIN_RESOURCES} granted={granted} onChange={setGranted} />
      </div>
      {state.error ? <p className="text-sm text-destructive" role="alert">{state.error}</p> : null}
      {/* Fixed at the bottom on a phone or tablet: the permission list makes this
          longer than the screen (Screen Rules §07). */}
      <StickyActionBar>
        <Button type="submit" disabled={pending} className="touch:h-11 touch:flex-1">
          {pending ? "Adding…" : "Add team member"}
        </Button>
      </StickyActionBar>
    </ActionForm>
  );
}
