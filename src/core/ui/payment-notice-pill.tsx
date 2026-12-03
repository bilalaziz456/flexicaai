import { AlertTriangle } from "lucide-react";
import { Notice } from "@/core/ui/notice";

/**
 * Clinic-facing subscription payment notice, shown to every clinic user while the
 * subscription is DUE (amber) or OVERDUE (red) but the workspace is still usable.
 * Rendered by the clinic shell only when `clinics.payment_notice_enabled` is on; the
 * super-admin / account manager can switch it off per clinic. A floating pill on a
 * computer, a bar under the top bar on a phone or tablet (`Notice`). No amount is
 * shown — it's a nudge, not an invoice.
 *
 * "Due" can be closed on a phone or tablet for the session; "overdue" cannot, because
 * access may be suspended and that is worth a line of the screen.
 */
export function PaymentNoticePill({ status }: { status: "due" | "overdue" }) {
  const overdue = status === "overdue";
  return (
    <Notice
      tone={overdue ? "danger" : "warning"}
      icon={<AlertTriangle />}
      dismissKey={overdue ? undefined : "payment-due"}
    >
      {overdue ? (
        <>
          <span className="font-semibold">Payment overdue</span>: access may be suspended soon.
        </>
      ) : (
        <>
          <span className="font-semibold">Payment due</span>: please settle your subscription to
          avoid interruption.
        </>
      )}
    </Notice>
  );
}
