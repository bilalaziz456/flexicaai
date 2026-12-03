import { Clock } from "lucide-react";
import { Notice } from "@/core/ui/notice";

/**
 * "Free trial · ends 16 Dec 2026 (12 days left)" — the bottom-centre pill every user
 * of a clinic on trial sees (owner, 2026-11-17), in the same place and style as the
 * connectivity and payment notices (a pill on a computer, a bar on a phone or tablet). Calm while there is time; amber in the last
 * `URGENT_DAYS`, when it also says who to call to keep going. Access ends on the date
 * by itself (`isClinicUsable`); this only makes sure nobody is surprised by it.
 */
const URGENT_DAYS = 7;

export function TrialNoticePill({
  endsOn,
  daysLeft,
  contact,
}: {
  /** Already formatted for display ("16 Dec 2026"). */
  endsOn: string;
  daysLeft: number;
  /** "Ali Raza, 0300…" — the account manager, else the company's number. */
  contact: string | null;
}) {
  const urgent = daysLeft <= URGENT_DAYS;
  const left = daysLeft <= 0 ? "ends today" : daysLeft === 1 ? "1 day left" : `${daysLeft} days left`;
  return (
    <Notice
      tone={urgent ? "warning" : "info"}
      icon={<Clock />}
      // Calm weeks can be closed on a phone or tablet; the last week cannot.
      dismissKey={urgent ? undefined : "trial"}
    >
      <span className="font-semibold">Free trial</span>: ends {endsOn} ({left})
      {urgent && contact ? <>. To continue, contact {contact}</> : null}
    </Notice>
  );
}
