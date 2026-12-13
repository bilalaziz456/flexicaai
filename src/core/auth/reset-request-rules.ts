/**
 * Who a forgotten-password request goes to — PURE, so the sign-in page, the panels
 * and the test agree (owner, 2026-12-14). Nothing is ever sent: the request waits
 * inside the app for someone who may already reset this person's password.
 *
 *   doctor / receptionist / manager → the clinic's admins
 *   clinic admin → the clinic's account manager; the super admin when there is none,
 *                  or the manager can no longer sign in. Never the clinic's other
 *                  admins: a fellow admin taking over an admin's account is exactly
 *                  what the chain is there to stop.
 *   company team (super_admin role) → the super admin (owner and full admins)
 *
 * A super admin who holds every capability can ALSO reset themselves with their
 * authenticator app (`canResetWithAuthenticator`); nobody else can.
 */

export const RESET_ROUTES = ["clinic_admins", "account_manager", "super_admin"] as const;
export type ResetRoute = (typeof RESET_ROUTES)[number];

/** An unanswered request ends after this many days; asking again then starts anew. */
export const RESET_REQUEST_TTL_DAYS = 7;

export type ResetRouting = { route: ResetRoute; assigneeId: string | null };

export function routeResetRequest(
  requester: { role: string; clinicId: string | null },
  manager: { id: string; canSignIn: boolean } | null,
): ResetRouting {
  if (requester.role === "super_admin" || !requester.clinicId) return { route: "super_admin", assigneeId: null };
  if (requester.role === "clinic_admin") {
    return manager?.canSignIn
      ? { route: "account_manager", assigneeId: manager.id }
      : { route: "super_admin", assigneeId: null };
  }
  return { route: "clinic_admins", assigneeId: null };
}

/** Still waiting: not closed, and asked for within the last 7 days. */
export function isOpenRequest(
  r: { resolvedAt: Date | null; lastRequestedAt: Date },
  now: Date = new Date(),
): boolean {
  if (r.resolvedAt) return false;
  return now.getTime() - r.lastRequestedAt.getTime() < RESET_REQUEST_TTL_DAYS * 86_400_000;
}

/** What the person is told — the same words whatever was typed, so the page never
 *  says whether a username exists. */
export const RESET_REQUEST_SENT =
  "If that username exists, your request has gone to the person who looks after your account — your clinic admin, or your account manager. Ask them to set a temporary password for you. You'll choose your own when you sign in.";

/** Who may act on a request, seen from the admin panel. */
export function adminSeesRequest(
  admin: { id: string; fullAdmin: boolean },
  r: { route: ResetRoute; assigneeId: string | null },
): boolean {
  if (r.route === "clinic_admins") return false;
  if (admin.fullAdmin) return true;
  return r.route === "account_manager" && r.assigneeId === admin.id;
}

/** A suggested temporary password: two short words and four digits ("Kite-4829-Lamp").
 *  Easy to read out on a call; they must replace it at sign-in. `rand` is injectable
 *  for tests and must return [0, 1). */
const WORDS = [
  "Kite", "Lamp", "Rose", "Moon", "Tree", "Bird", "Lake", "Star", "Rain", "Leaf",
  "Sand", "Boat", "Hill", "Fern", "Mint", "Pear", "Wave", "Snow", "Gold", "Jade",
];
export function suggestTemporaryPassword(rand: () => number): string {
  const w = () => WORDS[Math.floor(rand() * WORDS.length)];
  const n = String(Math.floor(rand() * 9000) + 1000);
  return `${w()}-${n}-${w()}`;
}
