/**
 * `core/clinics/location` — reading a pasted Google Maps location and building the
 * patient's "Get directions" link. The case that matters most is the SWAPPED pair:
 * saved, it would send every patient to the wrong country.
 */
import {
  directionsUrl,
  formatCoordinates,
  parseClinicLocation,
} from "@/core/clinics/location";
import { appointmentWhatsAppText } from "@/core/appointments/whatsapp-share";

let failures = 0;
function check(name: string, got: unknown, want: unknown) {
  const g = JSON.stringify(got);
  const w = JSON.stringify(want);
  if (g === w) console.log(`  ok   ${name}`);
  else {
    failures++;
    console.log(`  FAIL ${name}\n       got  ${g}\n       want ${w}`);
  }
}
const loc = (raw: string) => {
  const r = parseClinicLocation(raw);
  return "location" in r ? r.location : r;
};
const LAHORE = { latitude: 31.5204, longitude: 74.3587 };

console.log("parseClinicLocation");
check("as Google Maps copies it", loc("31.520400, 74.358700"), LAHORE);
check("space instead of comma", loc("31.5204 74.3587"), LAHORE);
check("address-bar URL with @", loc("https://www.google.com/maps/place/X/@31.5204,74.3587,17z/data=x"), LAHORE);
check("URL with ?q=", loc("https://maps.google.com/?q=31.5204,74.3587"), LAHORE);
check("degrees minutes seconds", formatCoordinates(loc(`31°31'13.4"N 74°21'31.3"E`) as typeof LAHORE), "31.520389, 74.358694");
check("rounded to 6 places", loc("31.52040000123, 74.3587"), LAHORE);
check("empty clears", parseClinicLocation("  "), { location: null });
check("swapped pair refused", "error" in parseClinicLocation("74.3587, 31.5204"), true);
check("out of range refused", "error" in parseClinicLocation("95, 74"), true);
check("short share link refused", "error" in parseClinicLocation("https://maps.app.goo.gl/abc123"), true);
check("Dubai accepted, no warning", parseClinicLocation("25.2048, 55.2708"), { location: { latitude: 25.2048, longitude: 55.2708 } });
check("London saved with a warning", "warning" in parseClinicLocation("51.5072, -0.1276"), true);

console.log("links");
check("directions", directionsUrl(LAHORE), "https://www.google.com/maps/dir/?api=1&destination=31.5204,74.3587");
const text = appointmentWhatsAppText({
  patientName: "P", clinicName: "C", when: "1 Dec", queueNumber: null, doctor: null,
  directions: directionsUrl(LAHORE),
});
check("share text ends with the link", text.split("\n").at(-1), `Get directions: ${directionsUrl(LAHORE)}`);
check("no pin, no line", appointmentWhatsAppText({ patientName: "P", clinicName: "C", when: "1 Dec", queueNumber: null, doctor: null }).includes("directions"), false);

if (failures) {
  console.log(`\n${failures} failed`);
  process.exit(1);
}
console.log("\nall passed");
