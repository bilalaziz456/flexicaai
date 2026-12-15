/**
 * Forgot password (owner, 2026-12-14): who a request goes to, when it counts as
 * waiting, who in the company panel may answer it, and the authenticator code being
 * tied to one 30-second step (so it cannot be used twice). Pure — no database.
 */
import {
  adminSeesRequest,
  isOpenRequest,
  routeResetRequest,
  suggestTemporaryPassword,
} from "../src/core/auth/reset-request-rules";
import { generateTotpSecret, totpStepFor } from "../src/core/auth/totp";
import { createHmac } from "node:crypto";
import { deviceLabel } from "../src/core/auth/device-label";

let failed = 0;
const check = (name: string, got: unknown, want: unknown) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) failed++;
  console.log(`  ${ok ? "✓" : "✗"} ${name}${ok ? "" : `\n      got  ${JSON.stringify(got)}\n      want ${JSON.stringify(want)}`}`);
};

console.log("Who it goes to");
const C = "clinic-1";
check("a doctor → the clinic's admins", routeResetRequest({ role: "doctor", clinicId: C }, null), { route: "clinic_admins", assigneeId: null });
check("a receptionist → the clinic's admins", routeResetRequest({ role: "receptionist", clinicId: C }, null).route, "clinic_admins");
check("a manager → the clinic's admins", routeResetRequest({ role: "manager", clinicId: C }, null).route, "clinic_admins");
check(
  "a clinic admin → their account manager",
  routeResetRequest({ role: "clinic_admin", clinicId: C }, { id: "am-1", canSignIn: true }),
  { route: "account_manager", assigneeId: "am-1" },
);
check(
  "a clinic admin whose manager can't sign in → the super admin",
  routeResetRequest({ role: "clinic_admin", clinicId: C }, { id: "am-1", canSignIn: false }),
  { route: "super_admin", assigneeId: null },
);
check("a clinic admin with no manager → the super admin", routeResetRequest({ role: "clinic_admin", clinicId: C }, null).route, "super_admin");
check("the company team → the super admin", routeResetRequest({ role: "super_admin", clinicId: null }, null).route, "super_admin");

console.log("Still waiting?");
const now = new Date("2026-12-14T12:00:00Z");
const daysAgo = (d: number) => new Date(now.getTime() - d * 86_400_000);
check("asked an hour ago", isOpenRequest({ resolvedAt: null, lastRequestedAt: new Date(now.getTime() - 3_600_000) }, now), true);
check("asked 6 days ago", isOpenRequest({ resolvedAt: null, lastRequestedAt: daysAgo(6) }, now), true);
check("asked 8 days ago → expired", isOpenRequest({ resolvedAt: null, lastRequestedAt: daysAgo(8) }, now), false);
check("answered", isOpenRequest({ resolvedAt: now, lastRequestedAt: now }, now), false);

console.log("Who may answer it in the company panel");
const full = { id: "a", fullAdmin: true };
const am = { id: "am-1", fullAdmin: false };
const other = { id: "am-2", fullAdmin: false };
check("a full admin sees a clinic admin's request", adminSeesRequest(full, { route: "account_manager", assigneeId: "am-1" }), true);
check("its account manager sees it", adminSeesRequest(am, { route: "account_manager", assigneeId: "am-1" }), true);
check("another account manager does not", adminSeesRequest(other, { route: "account_manager", assigneeId: "am-1" }), false);
check("an account manager does not see the company team's", adminSeesRequest(am, { route: "super_admin", assigneeId: null }), false);
check("nobody in the company panel sees a doctor's (the clinic admin answers)", adminSeesRequest(full, { route: "clinic_admins", assigneeId: null }), false);

console.log("Temporary password suggestion");
let seed = 1;
const rand = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
const pw = suggestTemporaryPassword(rand);
check("looks like Word-1234-Word", /^[A-Z][a-z]{3}-\d{4}-[A-Z][a-z]{3}$/.test(pw), true);
check("at least 8 characters", pw.length >= 8, true);

console.log("Authenticator code → its 30-second step");
// The RFC 6238 code for a step, computed here independently of totp.ts.
const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
function decode(s: string): Buffer {
  let bits = 0, value = 0; const out: number[] = [];
  for (const ch of s) { value = (value << 5) | B32.indexOf(ch); bits += 5; if (bits >= 8) { out.push((value >>> (bits - 8)) & 0xff); bits -= 8; } }
  return Buffer.from(out);
}
function codeAt(secret: string, step: number): string {
  const cb = Buffer.alloc(8); cb.writeBigUInt64BE(BigInt(step));
  const h = createHmac("sha1", decode(secret)).update(cb).digest();
  const o = h[h.length - 1] & 0xf;
  const bin = ((h[o] & 0x7f) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3];
  return String(bin % 1_000_000).padStart(6, "0");
}
const secret = generateTotpSecret();
const t = Date.UTC(2026, 11, 14, 12, 0, 15);
const step = Math.floor(t / 30_000);
check("this step's code", totpStepFor(secret, codeAt(secret, step), 1, t), step);
check("the previous step's code still works (clock drift)", totpStepFor(secret, codeAt(secret, step - 1), 1, t), step - 1);
check("a code two steps old does not", totpStepFor(secret, codeAt(secret, step - 2), 1, t), null);
check("letters are refused", totpStepFor(secret, "abcdef", 1, t), null);

console.log("Remembered device label");
check("Chrome on Windows", deviceLabel("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36"), "Chrome on Windows");
check("Edge on Windows", deviceLabel("Mozilla/5.0 (Windows NT 10.0) AppleWebKit/537.36 Chrome/131.0 Safari/537.36 Edg/131.0"), "Edge on Windows");
check("Safari on iPhone", deviceLabel("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1"), "Safari on iPhone");
check("Chrome on Android", deviceLabel("Mozilla/5.0 (Linux; Android 14; SM-A546E) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36"), "Chrome on Android");
check("no user agent", deviceLabel(null), "A browser");

console.log(failed ? `${failed} check(s) FAILED.` : "All checks passed.");
process.exit(failed ? 1 : 0);
