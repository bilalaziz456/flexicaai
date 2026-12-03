/**
 * A clinic's pin on the map and the "Get directions" link built from it (owner,
 * 2026-12-04: patients should be able to follow directions to the clinic).
 *
 * PURE (no DB, no server-only): the admin form checks as it is typed and the Server
 * Action re-checks with the same function, so the two cannot disagree.
 *
 * Coordinates are entered the way Google Maps hands them over — press and hold (or
 * right-click) the pin and copy "31.520400, 74.358700": LATITUDE FIRST, then
 * longitude. One pasted value rather than two boxes, because two boxes is how a
 * swapped pair gets saved.
 */

export type ClinicLocation = { latitude: number; longitude: number };

/** The map location is required (owner, 2026-12-04). */
export const LOCATION_REQUIRED = "Enter the clinic's map location — latitude, longitude from Google Maps.";

/** Six decimals is ~10 cm — more than any clinic door needs. */
const round6 = (n: number) => Math.round(n * 1e6) / 1e6;

const inRange = (lat: number, lng: number) => Math.abs(lat) <= 90 && Math.abs(lng) <= 180;

/**
 * Where FlexicaAI's clinics are: Pakistan and the Gulf (CLAUDE.md §1). A pin outside
 * this box is almost always a typo or a swapped pair, so the form says so.
 */
const REGION = { latMin: 12, latMax: 38, lngMin: 34, lngMax: 78 };
const inRegion = (lat: number, lng: number) =>
  lat >= REGION.latMin && lat <= REGION.latMax && lng >= REGION.lngMin && lng <= REGION.lngMax;

const NO_NUMBERS =
  "Paste the two numbers from Google Maps, like 31.520400, 74.358700. In Google Maps, press and hold (or right-click) the clinic's pin and copy the numbers shown. A shared maps.app.goo.gl link does not contain them.";

/** 31°31'13.4"N 74°21'31.3"E — the other way Google Maps writes a place. */
function parseDms(text: string): ClinicLocation | null {
  const part = String.raw`(\d{1,3})\s*°\s*(\d{1,2})\s*['′]\s*(\d{1,2}(?:\.\d+)?)\s*(?:"|″|'')\s*([NSEW])`;
  const m = new RegExp(`${part}[\\s,]+${part}`, "i").exec(text);
  if (!m) return null;
  const toDec = (d: string, mi: string, s: string, h: string) =>
    (Number(d) + Number(mi) / 60 + Number(s) / 3600) * (/[SW]/i.test(h) ? -1 : 1);
  const a = { v: toDec(m[1], m[2], m[3], m[4]), h: m[4].toUpperCase() };
  const b = { v: toDec(m[5], m[6], m[7], m[8]), h: m[8].toUpperCase() };
  // Written N/S first as a rule, but honour the letters if someone wrote E first.
  if (/[NS]/.test(a.h) && /[EW]/.test(b.h)) return { latitude: a.v, longitude: b.v };
  if (/[EW]/.test(a.h) && /[NS]/.test(b.h)) return { latitude: b.v, longitude: a.v };
  return null;
}

/**
 * Reads a pasted location. Accepts "31.5204, 74.3587", the same with a space instead
 * of the comma, a Google Maps address-bar URL ("…/@31.5204,74.3587,17z" or
 * "?q=31.5204,74.3587") and degrees-minutes-seconds. Empty clears the pin.
 *
 * A pair that is valid only the other way round inside Pakistan / the Gulf is
 * REFUSED rather than saved, because the link would send patients to the wrong
 * country; anything else outside that area is allowed, with `warning` set.
 */
export function parseClinicLocation(
  raw: string,
): { location: ClinicLocation | null; warning?: string } | { error: string } {
  const text = raw.trim();
  if (!text) return { location: null };

  let pair = parseDms(text);
  if (!pair) {
    // In a URL the pair follows "@" or "q=" / "query=" / "destination="; elsewhere it
    // is simply the first two numbers.
    const fromUrl = /(?:@|[?&](?:q|query|destination|ll)=)(-?\d{1,3}(?:\.\d+)?),\s*(-?\d{1,3}(?:\.\d+)?)/.exec(text);
    const plain = /^\s*(-?\d{1,3}(?:\.\d+)?)\s*[,\s]\s*(-?\d{1,3}(?:\.\d+)?)\s*$/.exec(text);
    const m = fromUrl ?? plain;
    if (!m) return { error: NO_NUMBERS };
    pair = { latitude: Number(m[1]), longitude: Number(m[2]) };
  }

  const { latitude, longitude } = pair;
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude) || !inRange(latitude, longitude)) {
    return { error: "Latitude must be between -90 and 90 and longitude between -180 and 180. Latitude comes first." };
  }
  if (!inRegion(latitude, longitude) && inRegion(longitude, latitude)) {
    return {
      error: `These look the wrong way round. Latitude comes first: ${formatCoordinates({ latitude: longitude, longitude: latitude })}.`,
    };
  }
  const location = { latitude: round6(latitude), longitude: round6(longitude) };
  return inRegion(latitude, longitude)
    ? { location }
    : { location, warning: "This point is outside Pakistan and the Gulf. Check it on the map before saving." };
}

/** "31.520400, 74.358700" — latitude first, as Google Maps shows it. */
export function formatCoordinates(l: ClinicLocation): string {
  return `${l.latitude.toFixed(6)}, ${l.longitude.toFixed(6)}`;
}

/** The pair from two nullable columns, or null when the clinic has no pin. */
export function clinicLocation(latitude: number | null | undefined, longitude: number | null | undefined): ClinicLocation | null {
  return latitude == null || longitude == null ? null : { latitude, longitude };
}

/**
 * The patient's "Get directions" link. Google's documented Maps URL: on a phone it
 * opens the Maps app with the route from wherever they are; on a computer, the
 * website. No API key, no cost, nothing about the patient in it.
 */
export function directionsUrl(l: ClinicLocation): string {
  return `https://www.google.com/maps/dir/?api=1&destination=${l.latitude},${l.longitude}`;
}

/** The pin itself, for whoever entered it to check it is on the right building. */
export function pinUrl(l: ClinicLocation): string {
  return `https://www.google.com/maps/search/?api=1&query=${l.latitude},${l.longitude}`;
}
