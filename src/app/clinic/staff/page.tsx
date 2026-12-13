import Link from "next/link";
import { formatSpecialties } from "@/core/users/doctor-specialties";
import { TableCard } from "@/core/ui/table-card";
import { EmptyState } from "@/core/ui/empty-state";
import { ChevronRight, Download, Phone, Plus, UserPlus } from "lucide-react";
import { formatPhoneForDisplay } from "@/core/lib/phone";
import { requireWorkspace } from "@/core/auth/user";
import { listClinicStaff } from "@/core/users/staff-list";
import { openClinicResetRequests } from "@/core/auth/reset-requests";
import { Badge } from "@/core/ui/badge";
import { buttonVariants } from "@/core/ui/button";
import { cn } from "@/core/lib/utils";
import { pageOffset, parsePage, parsePageSize } from "@/core/lib/pagination";
import { Pagination } from "@/core/ui/pagination";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/core/ui/table";
import { describeAvailability } from "@/core/lib/availability";
import { displayStaffName } from "@/core/types/auth";
import { FlashToast } from "@/core/ui/toast";
import { RowLink } from "@/core/ui/row-link";
import { StaffSearch } from "./staff-search";

/** Clinic Admin: the staff list, with search + add. Mirrors the admin flow. */
export default async function ClinicStaffPage({
  searchParams,
}: {
  searchParams: Promise<{
    q?: string;
    page?: string;
    size?: string;
    created?: string;
    updated?: string;
  }>;
}) {
  const user = await requireWorkspace("staff");
  const { clinicId } = user;
  // Viewing staff needs `staff:view`; creating/managing stays clinic-admin-only.
  const canCreate = user.role === "clinic_admin";
  const sp = await searchParams;
  const query = sp.q?.trim();
  const page = parsePage(sp.page);
  const pageSize = parsePageSize(sp.size);
  const toastMessage = sp.created
    ? "Team member added."
    : sp.updated
      ? "Team member updated."
      : null;

  // Search + role filter + paging live in core, shared with the CSV export (ADR-014).
  const { rows: staff, total } = await listClinicStaff(clinicId, query ?? "", {
    offset: pageOffset(page, pageSize),
    limit: pageSize,
  });
  // Who asked for a password reset — the clinic admin is the one who answers.
  const resetRequests = canCreate ? await openClinicResetRequests(clinicId) : new Map<string, Date>();

  return (
    <div className="space-y-6">
      <FlashToast message={toastMessage} />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-[-0.02em]">Team</h1>
          <p className="max-w-prose text-sm leading-relaxed text-muted-foreground">
            {total} staff member{total === 1 ? "" : "s"}
            {query ? ` matching “${query}”` : ""}.
          </p>
        </div>
        <div className="flex items-center gap-2">
          {total > 0 ? (
            <a
              href={`/api/staff/export${query ? `?q=${encodeURIComponent(query)}` : ""}`}
              className={cn(buttonVariants({ variant: "outline" }))}
            >
              <Download className="size-4" aria-hidden="true" /> CSV
            </a>
          ) : null}
          {/* Desktop/tablet: inline button. Hidden on mobile (see FAB below). */}
          {canCreate ? (
            <Link
              href="/clinic/staff/new"
              className={cn(buttonVariants(), "hidden sm:inline-flex")}
            >
              Add team member
            </Link>
          ) : null}
        </div>
      </div>

      <StaffSearch initial={query ?? ""} />

      <Pagination
        page={page}
        pageSize={pageSize}
        total={total}
        basePath="/clinic/staff"
        searchParams={sp}
        unit="team member"
      />

      {staff.length === 0 ? (
        <EmptyState
          icon={UserPlus}
          title={query ? "No matching team members" : "No team members yet"}
          description={
            query
              ? `Nothing matches “${query}”. Try a name, username or mobile number.`
              : "Add your first doctor or receptionist to start booking against them."
          }
        />
      ) : (
        <TableCard>
          {/* Desktop: full table. */}
          <div className="hidden md:block">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Name</TableHead>
                  <TableHead>Mobile number</TableHead>
                  <TableHead>Username</TableHead>
                  <TableHead>Role</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right"></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {staff.map((u) => (
                  <RowLink key={u.id} href={`/clinic/staff/${u.id}`} className="border-b">
                    <TableCell className="font-medium">
                      {displayStaffName(u.prefix, u.fullName, u.username)}
                      {u.role === "doctor" && u.specialties.length > 0 ? (
                        <span className="block text-xs font-normal text-muted-foreground">
                          {formatSpecialties(u.specialties)}
                        </span>
                      ) : null}
                      {u.role === "doctor" ? <DoctorProfileMarks u={u} /> : null}
                    </TableCell>
                    <TableCell>
                      <StaffPhone phone={u.phone} />
                    </TableCell>
                    <TableCell>
                      {u.hasLogin ? u.username : <Badge variant="warning">No login yet</Badge>}
                    </TableCell>
                    <TableCell>
                      <Badge variant="secondary">{u.role}</Badge>
                    </TableCell>
                    <TableCell>
                      {u.isActive ? (
                        "Active"
                      ) : (
                        <span className="text-muted-foreground">Suspended</span>
                      )}
                      {resetRequests.has(u.id) ? (
                        <Badge variant="info" className="ml-2">Password reset requested</Badge>
                      ) : null}
                    </TableCell>
                    <TableCell className="text-right">
                      <Link
                        href={`/clinic/staff/${u.id}`}
                        className={cn(
                          buttonVariants({ variant: "outline", size: "sm" }),
                        )}
                      >
                        Open
                        <ChevronRight className="size-4" aria-hidden="true" />
                      </Link>
                    </TableCell>
                  </RowLink>
                ))}
              </TableBody>
            </Table>
          </div>

          {/* Mobile: stacked cards — no horizontal scroll; icon-only actions. */}
          <ul className="divide-y divide-border/60 rounded-lg border border-border/60 md:hidden">
            {staff.map((u) => (
              <RowLink
                key={u.id}
                as="li"
                href={`/clinic/staff/${u.id}`}
                className="block space-y-2 p-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium">
                    {displayStaffName(u.prefix, u.fullName, u.username)}
                  </span>
                  <Badge variant="secondary">{u.role}</Badge>
                </div>
                {u.role === "doctor" && u.specialties.length > 0 ? (
                  <div className="text-sm text-foreground/80">{formatSpecialties(u.specialties)}</div>
                ) : null}
                {u.role === "doctor" ? <DoctorProfileMarks u={u} /> : null}
                <div className="text-sm text-muted-foreground">
                  {u.hasLogin ? `@${u.username}` : <Badge variant="warning">No login yet</Badge>} ·{" "}
                  {u.isActive ? "Active" : "Suspended"}
                </div>
                {resetRequests.has(u.id) ? <Badge variant="info">Password reset requested</Badge> : null}
                <StaffPhone phone={u.phone} />
                {u.role === "doctor" ? (
                  <div className="text-xs text-muted-foreground">
                    {describeAvailability(u.availability)} ·{" "}
                    {u.dailyLimit > 0 ? `${u.dailyLimit}/day` : "no daily limit"}
                    {u.fee > 0
                      ? ` · Rs ${new Intl.NumberFormat("en-PK").format(u.fee)}`
                      : ""}
                  </div>
                ) : null}
                <Link
                  href={`/clinic/staff/${u.id}`}
                  className={cn(
                    buttonVariants({ variant: "outline", size: "sm" }),
                  )}
                >
                  Open
                  <ChevronRight className="size-4" aria-hidden="true" />
                </Link>
              </RowLink>
            ))}
          </ul>
        </TableCard>
      )}

      {/* Mobile: floating "+" to add a team member (replaces the header button). */}
      {canCreate ? (
        <Link
          href="/clinic/staff/new"
          aria-label="Add team member"
          className={cn(
            buttonVariants({ size: "icon" }),
            "fixed bottom-[calc(1.5rem+var(--bottom-bar-h,0px))] right-6 z-50 size-14 rounded-full shadow-lg sm:hidden",
          )}
        >
          <Plus className="size-6" aria-hidden="true" />
        </Link>
      ) : null}
    </div>
  );
}

/**
 * What a doctor's profile for patients still lacks (PA-CL-4): "Profile incomplete"
 * until it has a specialty, degree, practising since, national identity number and
 * photo — doctors added before
 * the profile existed included — and "Registration number not added" so the clinic
 * remembers to add it once the doctor has one.
 */
function DoctorProfileMarks({
  u,
}: {
  u: {
    specialties: string[];
    hasDegree: boolean;
    practisingSinceYear: number | null;
    hasPhoto: boolean;
    hasRegistration: boolean;
    hasNationalId: boolean;
  };
}) {
  const complete =
    u.specialties.length > 0 &&
    u.hasDegree &&
    u.practisingSinceYear !== null &&
    u.hasNationalId &&
    u.hasPhoto;
  if (complete && u.hasRegistration) return null;
  return (
    <span className="mt-1 flex flex-wrap gap-1.5 text-xs font-normal">
      {complete ? null : <Badge variant="outline">Profile incomplete</Badge>}
      {u.hasRegistration ? null : (
        <span className="text-muted-foreground">Registration number not added</span>
      )}
    </span>
  );
}

/**
 * A team member's mobile on the Team list (owner, 2026-12-11): tap to call, as the
 * desk writes it ("0345 0186120"). Members added before the number was required say
 * so, so the clinic knows whose record to open and complete.
 */
function StaffPhone({ phone }: { phone: string | null }) {
  if (!phone) return <span className="text-sm text-warning-text">No number yet</span>;
  return (
    <a
      href={`tel:${phone}`}
      className="inline-flex min-h-6 items-center gap-1.5 text-sm tabular-nums hover:underline"
    >
      <Phone className="size-3.5 text-muted-foreground" aria-hidden="true" />
      {formatPhoneForDisplay(phone)}
    </a>
  );
}
