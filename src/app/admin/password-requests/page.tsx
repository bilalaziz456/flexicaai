import { KeyRound } from "lucide-react";
import { requireRole } from "@/core/auth/user";
import { canManageTeam } from "@/core/auth/admin-permissions";
import { openAdminResetRequests } from "@/core/auth/reset-requests";
import { formatDateTime12h } from "@/core/lib/date-time";
import { Badge } from "@/core/ui/badge";
import { Card, CardContent } from "@/core/ui/card";
import { EmptyState } from "@/core/ui/empty-state";
import { ResetRequestNotice } from "@/core/ui/reset-request-notice";
import { dismissRequest, resetFromRequest } from "./actions";

const ROLE_LABEL: Record<string, string> = {
  clinic_admin: "Clinic admin",
  super_admin: "Company team",
};

/**
 * Password requests (owner, 2026-12-14): people who pressed "Forgot password" and are
 * waiting for us — clinic admins (for their account manager, or a full admin when the
 * clinic has none) and the company team (for a full admin). Doctors, receptionists and
 * managers ask their clinic admin instead, so they are not here.
 */
export default async function PasswordRequestsPage() {
  const admin = await requireRole("super_admin");
  const requests = await openAdminResetRequests({ id: admin.id, fullAdmin: canManageTeam(admin) });

  return (
    <div className="mx-auto max-w-3xl space-y-6 p-4 desk:p-6">
      <header>
        <h1 className="text-2xl font-semibold tracking-tight">Password requests</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Check it&apos;s really them — a call to the number you have — then set a temporary password and tell them.
          They choose their own when they sign in. Nothing is sent by email or WhatsApp.
        </p>
      </header>

      {requests.length === 0 ? (
        <Card>
          <CardContent>
            <EmptyState
              icon={KeyRound}
              title="No one is waiting"
              description="When a clinic admin or a team member presses Forgot password, their request shows here."
            />
          </CardContent>
        </Card>
      ) : (
        <ul className="space-y-3">
          {requests.map((r) => (
            <li key={r.id}>
              <Card>
                <CardContent className="space-y-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium">{r.name}</span>
                    <Badge variant="secondary">{ROLE_LABEL[r.role] ?? r.role}</Badge>
                    {r.clinicName ? <span className="text-sm text-muted-foreground">{r.clinicName}</span> : null}
                  </div>
                  <p className="text-sm text-muted-foreground">
                    @{r.username} · asked {formatDateTime12h(r.lastRequestedAt)}
                    {r.requestCount > 1 ? ` · ${r.requestCount} times` : ""}
                    {r.route === "super_admin" && r.role === "clinic_admin" ? " · their clinic has no account manager" : ""}
                  </p>
                  <ResetRequestNotice
                    compact
                    name={r.name}
                    when={formatDateTime12h(r.lastRequestedAt)}
                    resetAction={resetFromRequest.bind(null, r.id)}
                    dismissAction={dismissRequest.bind(null, r.id)}
                  />
                </CardContent>
              </Card>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
