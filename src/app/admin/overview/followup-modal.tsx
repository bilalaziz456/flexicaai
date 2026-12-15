"use client";

import { useState, useTransition } from "react";
import { CalendarClock } from "lucide-react";
import { Button } from "@/core/ui/button";
import { Dialog } from "@/core/ui/dialog";
import { DatePicker } from "@/core/ui/date-picker";
import { Input } from "@/core/ui/input";

/** A follow-up server action: set (with a date) or clear (at = null) a clinic's
 *  follow-up, returning a save/error state. Health and payment follow-ups share it. */
export type FollowupAction = (
  clinicId: string,
  input: { at?: string | null; note?: string | null },
) => Promise<{ error?: string; saved?: boolean }>;

/** YYYY-MM-DD `n` days from today, for the date input default / min. */
function inDays(n: number): string {
  const d = new Date();
  d.setDate(d.getDate() + n);
  return d.toISOString().slice(0, 10);
}

/**
 * Reusable follow-up control for a clinic on the Owner Overview — opens a small modal
 * to set a follow-up date + note, or clear it. Backed by whichever `action` is passed
 * (health-alert snooze OR payment-due promise). Lives inside interactive cells, so
 * RowLink navigation ignores it (it's a real control). Built on the shared `Dialog`.
 */
export function FollowupModal({
  clinicId,
  clinicName,
  followupAt,
  followupNote,
  action,
  description,
  notePlaceholder,
  idleLabel = "Follow up",
  activeLabel = "Following up",
}: {
  clinicId: string;
  clinicName: string;
  /** ISO string of the current follow-up date, or null. */
  followupAt: string | null;
  followupNote: string | null;
  action: FollowupAction;
  description: string;
  notePlaceholder?: string;
  idleLabel?: string;
  activeLabel?: string;
}) {
  const active = followupAt !== null;
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [date, setDate] = useState(followupAt ? followupAt.slice(0, 10) : inDays(7));
  const [note, setNote] = useState(followupNote ?? "");

  function save(clear: boolean) {
    if (pending) return;
    start(async () => {
      setError(null);
      const r = await action(clinicId, clear ? { at: null } : { at: date || null, note });
      if (r.error) {
        setError(r.error);
        return;
      }
      setOpen(false);
    });
  }

  return (
    <>
      <Button
        type="button"
        variant={active ? "secondary" : "outline"}
        size="sm"
        onClick={() => setOpen(true)}
      >
        <CalendarClock className="size-4" aria-hidden="true" />
        <span className="hidden sm:inline">{active ? activeLabel : idleLabel}</span>
      </Button>

      {/* The shared Dialog: a centred modal on a computer, a bottom sheet that swipes
          away on a phone or tablet (owner, 2026-12-16). */}
      <Dialog
        open={open}
        onOpenChange={setOpen}
        title={`Follow up: ${clinicName}`}
        description={description}
        footer={
          <>
            {active ? (
              <Button type="button" variant="ghost" onClick={() => save(true)} disabled={pending} className="desk:mr-auto">
                Clear
              </Button>
            ) : null}
            <Button type="button" variant="outline" onClick={() => setOpen(false)} disabled={pending}>
              Cancel
            </Button>
            <Button type="button" onClick={() => save(false)} disabled={pending || !date}>
              {pending ? "Saving…" : "Save"}
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <label className="block text-sm">
            <span className="mb-1 block text-xs text-muted-foreground">Follow-up date</span>
            <DatePicker ariaLabel="Follow-up date" value={date} min={inDays(0)} onChange={setDate} />
          </label>
          <label className="block text-sm">
            <span className="mb-1 block text-xs text-muted-foreground">Note (optional)</span>
            <Input
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder={notePlaceholder}
              maxLength={300}
            />
          </label>
          {error ? <p className="text-sm text-destructive" role="alert">{error}</p> : null}
        </div>
      </Dialog>
    </>
  );
}
