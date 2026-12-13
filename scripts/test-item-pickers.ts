/** Search box / tick boxes per person (owner, 2026-12-14): stored values read safely. */
import { DEFAULT_ITEM_PICKERS, itemPickerKeysAllowed, itemPickersOf } from "../src/core/users/item-pickers";

let failed = 0;
const check = (name: string, got: unknown, want: unknown) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) failed++;
  console.log(`  ${ok ? "✓" : "✗"} ${name}${ok ? "" : `\n      got  ${JSON.stringify(got)}\n      want ${JSON.stringify(want)}`}`);
};

check("nothing stored = search everywhere", itemPickersOf(null), DEFAULT_ITEM_PICKERS);
check("one switch off", itemPickersOf({ invoiceServices: "ticks" }).invoiceServices, "ticks");
check("…the others stay search", itemPickersOf({ invoiceServices: "ticks" }).appointmentProcedures, "search");
check("a bad value is ignored", itemPickersOf({ invoiceServices: "chips" }), DEFAULT_ITEM_PICKERS);
check("only the desk's appointment switches", itemPickerKeysAllowed({ appointments: true, invoices: false }), ["appointmentProcedures", "appointmentServices"]);
check("nobody who neither books nor bills", itemPickerKeysAllowed({ appointments: false, invoices: false }), []);

console.log(failed ? `${failed} check(s) FAILED.` : "All checks passed.");
process.exit(failed ? 1 : 0);
