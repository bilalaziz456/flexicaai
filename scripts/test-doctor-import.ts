/**
 * Bulk doctor import (owner, 2026-12-11): the row rules (pure) and a real
 * preview → commit → undo on a throwaway clinic. Run:
 *   tsx --env-file=.env.local --tsconfig scripts/_seed/tsconfig.json scripts/test-doctor-import.ts
 */
import { randomUUID } from "node:crypto";
import { eq, inArray } from "drizzle-orm";
import { db } from "../src/core/db";
import { clinics, importBatches, sessions, users } from "../src/core/db/schema";
import { previewImport, commitImport, undoBatch } from "../src/core/admin/import";
import { parseClockTime, parseWorkingDays, usernameBase, validateDoctorRow } from "../src/core/admin/import/doctor-rows";
import { hashPassword, verifyPassword } from "../src/core/auth/password";
import { NO_LOGIN_HASH } from "../src/core/auth/no-login";
import { getClinicStaffMember, setUpClinicStaffLogin } from "../src/core/users/clinic-staff";

let failures = 0;
function check(name: string, got: unknown, want: unknown) {
  const g = JSON.stringify(got);
  const w = JSON.stringify(want);
  if (g === w) console.log(`  ✓ ${name}`);
  else {
    failures++;
    console.log(`  ✗ ${name}\n      got  ${g}\n      want ${w}`);
  }
}
const toBuf = (s: string): ArrayBuffer => new TextEncoder().encode(s).buffer;
const actor = { id: randomUUID(), name: "Doctor Import Test" };

async function main() {
  console.log("Days and times:");
  check("Mon-Sat", parseWorkingDays("Mon-Sat"), [1, 2, 3, 4, 5, 6]);
  check("Mon, Wed, Fri", parseWorkingDays("Mon, Wed, Fri"), [1, 3, 5]);
  check("Sat to Mon wraps", parseWorkingDays("Sat to Mon"), [1, 6, 0]);
  check("daily", parseWorkingDays("daily"), [1, 2, 3, 4, 5, 6, 0]);
  check("nonsense", parseWorkingDays("weekdays-ish"), null);
  check("5:00 PM", parseClockTime("5:00 PM"), "17:00");
  check("5pm", parseClockTime("5pm"), "17:00");
  check("12 am", parseClockTime("12 am"), "00:00");
  check("09:30", parseClockTime("09:30"), "09:30");
  check("25:00 refused", parseClockTime("25:00"), null);
  check("username base", usernameBase("Dr", "Ayesha  Khan"), "dr.ayesha.khan");

  console.log("Row rules (Add team member's):");
  const good = { full_name: "Dr. Ayesha Khan", phone: "03001234567", specialty: "Orthodontist; General Dentist", cnic: "35202-1234567-1" };
  const r = validateDoctorRow(good);
  check("ready", r.kind, "ready");
  if (r.kind === "ready") {
    check("title defaults to Dr, name loses its Dr.", [r.data.prefix, r.data.fullName], ["Dr", "Ayesha Khan"]);
    check("phone E.164", r.data.phone, "+923001234567");
    check("two specialties", r.data.specialties, ["Orthodontist", "General Dentist"]);
    check("no hours → warned", r.warnings.length, 1);
  }
  check("missing CNIC refused", validateDoctorRow({ ...good, cnic: "" }).kind, "error");
  check("a password without a username refused", validateDoctorRow({ ...good, username: "", password: "Secret1234" }).kind, "error");
  check("username alone accepted (no login yet)", validateDoctorRow({ ...good, username: "dr.alone", password: "" }).kind, "ready");
  const noDash = validateDoctorRow({ ...good, cnic: "3520212345671" });
  const spaced = validateDoctorRow({ ...good, cnic: "35202 1234567 1" });
  check(
    "CNIC without dashes = with dashes",
    [noDash.kind === "ready" && noDash.data.nationalId.digits, spaced.kind === "ready" && spaced.data.nationalId.digits],
    ["3520212345671", "3520212345671"],
  );
  check("bad CNIC refused", validateDoctorRow({ ...good, cnic: "1234" }).kind, "error");
  check("missing specialty refused", validateDoctorRow({ ...good, specialty: "" }).kind, "error");
  check("missing mobile refused", validateDoctorRow({ ...good, phone: "" }).kind, "error");
  check("short password refused", validateDoctorRow({ ...good, password: "abc" }).kind, "error");
  check("unknown title refused", validateDoctorRow({ ...good, title: "Sir" }).kind, "error");
  const hours = validateDoctorRow({ ...good, days: "Mon-Fri", start_time: "5 pm", end_time: "10 pm" });
  check("hours set", hours.kind === "ready" ? hours.data.availability.length : -1, 5);

  console.log("Preview → commit → undo:");
  const [clinic] = await db.insert(clinics).values({ name: `DOCTOR IMPORT TEST ${Date.now()}` }).returning({ id: clinics.id });
  const cid = clinic.id;
  const stamp = Date.now().toString(36);
  try {
    const csv =
      "title,full_name,phone,specialty,cnic,consultation_fee,daily_limit,days,start_time,end_time,username,password\r\n" +
      "Dr,Ayesha Khan,03001234567,Orthodontist,35202-1234567-1,2000,20,Mon-Sat,5:00 PM,10:00 PM,,\r\n" +
      `Dr,Bilal Ahmed,03001112222,General Dentist,35202-7654321-3,1500,,,,,doc.${stamp},Secret1234\r\n` +
      "Dr,Same Card,03003334444,Endodontist,3520212345671,,,,,,,\r\n" + // same CNIC typed without dashes → duplicate
      "Dr,No Card,03005556666,Endodontist,,,,,,,,\r\n"; // no CNIC → error
    const p = await previewImport(cid, "doctors", "d.csv", toBuf(csv));
    check("ready 2, duplicate 1, error 1", [p.ready, p.duplicates, p.errored], [2, 1, 1]);
    check("a CNIC repeated in the file names the first row", p.issues.some((x) => x.message.includes("also in row 2 of the file")), true);

    const res = await commitImport(cid, "doctors", "d.csv", toBuf(csv), actor);
    check("imported 2", res.imported, 2);
    const creds = res.credentials ?? [];
    check("generated username for Ayesha", creds[0]?.username.startsWith("dr.ayesha.khan"), true);
    // No username/password in the sheet → no login yet; Bilal's sheet login is saved.
    check("Ayesha has no login yet, Bilal has his sheet's", [creds[0]?.hasLogin, creds[1]?.hasLogin], [false, true]);
    check("no password is returned", creds.every((c) => !("password" in c)), true);

    const rows = await db
      .select({ id: users.id, username: users.username, role: users.role, hash: users.passwordHash, must: users.mustChangePassword, avail: users.availability, fee: users.consultationFee, masked: users.nationalIdMasked, perms: users.permissions })
      .from(users)
      .where(eq(users.clinicId, cid));
    check("two doctor accounts", rows.map((u) => u.role).sort(), ["doctor", "doctor"]);
    check("must change password", rows.every((u) => u.must), true);
    const ayesha = rows.find((u) => u.username === creds[0]?.username);
    check("Ayesha's password is the no-login marker", ayesha?.hash, NO_LOGIN_HASH);
    check("no password signs Ayesha in", ayesha ? await verifyPassword(NO_LOGIN_HASH, ayesha.hash) : true, false);
    const bilal = rows.find((u) => u.username === `doc.${stamp}`);
    check("Bilal signs in with the sheet's password", bilal ? await verifyPassword("Secret1234", bilal.hash) : false, true);
    check("Team shows Ayesha with no login", (await getClinicStaffMember(cid, ayesha!.id))?.hasLogin, false);
    check("the clinic admin sets Ayesha's login", await setUpClinicStaffLogin(cid, ayesha!.id, `ayesha.${stamp}`, await hashPassword("Welcome123")), true);
    const ayeshaNow = (await db.select({ hash: users.passwordHash, u: users.username }).from(users).where(eq(users.id, ayesha!.id)))[0];
    check("her new login works", [ayeshaNow.u, await verifyPassword("Welcome123", ayeshaNow.hash)], [`ayesha.${stamp}`, true]);
    check("set up login cannot replace a working password", await setUpClinicStaffLogin(cid, ayesha!.id, `x.${stamp}`, await hashPassword("Other1234")), false);
    check("hours Mon–Sat", (ayesha?.avail as unknown[] | undefined)?.length, 6);
    check("fee", ayesha?.fee, 2000);
    check("CNIC stored masked only", ayesha?.masked, "35202-*****67-1");
    check("doctor's default permissions", (ayesha?.perms?.length ?? 0) > 0, true);

    console.log("Again → all duplicates:");
    const again = await previewImport(cid, "doctors", "d.csv", toBuf(csv));
    check("ready 0", again.ready, 0);
    check("a CNIC already at the clinic says so", again.issues.some((x) => x.message.includes("already a team member at this clinic")), true);

    console.log("A taken username → added with no login:");
    const taken =
      "title,full_name,phone,specialty,cnic,username,password\r\n" +
      `Dr,Sana Iqbal,03007778888,Endodontist,35202-1111111-1,doc.${stamp},Another123\r\n`;
    const tp = await previewImport(cid, "doctors", "t.csv", toBuf(taken));
    check("ready, with a warning", [tp.ready, tp.errored, tp.warnings], [1, 0, 1]);
    check("the warning names the username", tp.issues.some((x) => x.level === "warning" && x.message.includes(`doc.${stamp}`)), true);
    const tr = await commitImport(cid, "doctors", "t.csv", toBuf(taken), actor);
    const sana = tr.credentials?.[0];
    check("Sana added with no login, under a made-up username", [tr.imported, sana?.hasLogin, sana?.username.startsWith("dr.sana.iqbal")], [1, false, true]);

    const ids = rows.map((u) => u.id);
    await db.insert(sessions).values({ userId: ids[0], tokenHash: `t-${stamp}`, expiresAt: new Date(Date.now() + 3600_000) });
    const ok = await undoBatch(cid, res.batchId, actor);
    check("undo ok", ok, true);
    const after = await db.select({ del: users.deletedAt }).from(users).where(inArray(users.id, ids));
    check("both trashed", after.every((u) => u.del != null), true);
    const left = await db.select({ id: sessions.id }).from(sessions).where(inArray(sessions.userId, ids));
    check("their sessions ended", left.length, 0);
  } finally {
    await db.delete(sessions).where(inArray(sessions.userId, db.select({ id: users.id }).from(users).where(eq(users.clinicId, cid))));
    await db.delete(users).where(eq(users.clinicId, cid));
    await db.delete(importBatches).where(eq(importBatches.clinicId, cid));
    await db.delete(clinics).where(eq(clinics.id, cid));
  }

  console.log(failures === 0 ? "\nALL PASSED" : `\n${failures} FAILED`);
  process.exit(failures === 0 ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(2);
});
