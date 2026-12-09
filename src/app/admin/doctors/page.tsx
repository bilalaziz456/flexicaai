import Link from "next/link";
import { requireAdminCapability } from "@/core/auth/user";
import { canManageTeam } from "@/core/auth/admin-permissions";
import { listDoctorMismatches } from "@/core/admin/doctor-mismatches";
import { PageHeader } from "@/core/ui/page-header";
import { EmptyState } from "@/core/ui/empty-state";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/core/ui/card";
import { formatDateTime12h } from "@/core/lib/date-time";

/**
 * Doctor details (PA-CL-11, owner 2026-12-10): one doctor — one national identity
 * number — at several clinics whose copies of his own details disagree. The patient
 * app shows the most recently saved, so the team chases the clinic whose copy is
 * older. `doctors:view`; an account manager sees only doctors at their own clinics,
 * and another manager's clinic is not named to them.
 */
export default async function DoctorDetailsPage() {
  const admin = await requireAdminCapability("doctors:view");
  const mismatches = await listDoctorMismatches({ assignedTo: canManageTeam(admin) ? null : admin.id });

  return (
    <div className="space-y-6">
      <PageHeader
        title="Doctor details"
        description="Doctors who work at more than one clinic, where the clinics have saved different details about them. Patients see the most recently saved; ask the other clinic to correct theirs. Specialties and treatments may differ per clinic and are not listed here."
      />
      {mismatches.length === 0 ? (
        <Card>
          <CardContent>
            <EmptyState
              title="No differences"
              description="Every doctor who works at several clinics has the same details at each of them."
            />
          </CardContent>
        </Card>
      ) : (
        mismatches.map((m) => (
          <Card key={m.copies[0].userId}>
            <CardHeader>
              <CardTitle>{m.copies[0].doctorName}</CardTitle>
              <CardDescription>
                CNIC {m.maskedId ?? "—"} · at {m.copies.length} clinics
              </CardDescription>
            </CardHeader>
            <CardContent>
              <ul className="divide-y rounded-lg border">
                {m.copies.map((c, i) => (
                  <li key={c.userId} className="space-y-1.5 p-3">
                    <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                      <p className="text-sm font-medium">
                        {c.managed ? (
                          <Link href={`/admin/clinics/${c.clinicId}`} className="hover:underline">
                            {c.clinicName}
                          </Link>
                        ) : (
                          "Another clinic"
                        )}
                        <span className="font-normal text-muted-foreground"> · {c.doctorName}</span>
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {i === 0 ? "Most recently saved — patients see these · " : "Saved "}
                        {formatDateTime12h(c.updatedAt)}
                      </p>
                    </div>
                    {c.differences.length > 0 ? (
                      <dl className="grid gap-1 text-sm">
                        {c.differences.map((d) => (
                          <div key={d.field} className="grid gap-x-3 sm:grid-cols-[9rem_1fr]">
                            <dt className="text-muted-foreground">{d.label}</dt>
                            <dd>
                              <span className="text-warning-text">{d.mine}</span>
                              <span className="text-muted-foreground"> — newest says {d.theirs}</span>
                            </dd>
                          </div>
                        ))}
                      </dl>
                    ) : i > 0 ? (
                      <p className="text-xs text-muted-foreground">Same as the newest.</p>
                    ) : null}
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>
        ))
      )}
    </div>
  );
}
