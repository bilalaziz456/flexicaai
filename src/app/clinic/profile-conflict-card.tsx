"use client";

import { useEffect, useRef } from "react";
import { Button } from "@/core/ui/button";
import type { ProfileConflict } from "@/core/users/doctor-profile-match";

/**
 * The doctor's profile at another clinic says something else (PA-CL-11, owner
 * 2026-12-10). Shown above the profile after a save was held back: each difference
 * side by side, then two ways on — take the other clinic's values into the form (and
 * save again), or keep this clinic's and save as it is. The other clinic is never
 * named: only the doctor's own details cross between clinics.
 *
 * Each held-back save scrolls the card into view and moves focus to it (owner,
 * 2026-12-10): the form is long and the Save button sits below the profile, so
 * without it the person sees only a toast and has to hunt for what it means.
 *
 * "Keep mine and save" is a SUBMIT button carrying `profileCheck=keep`, so the save
 * goes through with exactly what is in the form.
 */
export function ProfileConflictCard({
  conflict,
  onUseTheirs,
}: {
  conflict: ProfileConflict;
  onUseTheirs: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  // Keyed on the conflict object: every save returns a new one, so a second
  // held-back save scrolls back to it too.
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.scrollIntoView({ behavior: "smooth", block: "center" });
    el.focus({ preventScroll: true });
  }, [conflict]);

  return (
    <div ref={ref} tabIndex={-1} role="alert" className="space-y-3 outline-none rounded-lg border border-warning/40 bg-warning/8 p-3">
      <div>
        <p className="text-sm font-medium">This doctor&apos;s profile at another clinic is different</p>
        <p className="text-xs text-muted-foreground">
          A doctor&apos;s own details should match at every clinic. Patients see the most recently saved
          ones.
        </p>
      </div>
      <dl className="grid gap-2 text-sm">
        {conflict.differences.map((d) => (
          <div key={d.field} className="grid gap-1 sm:grid-cols-[9rem_1fr_1fr] sm:gap-3">
            <dt className="font-medium">{d.label}</dt>
            <dd>
              <span className="block text-xs text-muted-foreground">Here</span>
              {d.mine}
            </dd>
            <dd>
              <span className="block text-xs text-muted-foreground">Other clinic</span>
              {d.theirs}
            </dd>
          </div>
        ))}
      </dl>
      <div className="flex flex-wrap gap-2">
        <Button type="button" size="sm" onClick={onUseTheirs}>
          Use the other clinic&apos;s details
        </Button>
        <Button type="submit" size="sm" variant="outline" name="profileCheck" value="keep">
          Keep these and save
        </Button>
      </div>
    </div>
  );
}
