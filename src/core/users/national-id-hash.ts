import "server-only";

import { createHmac } from "node:crypto";

import { isProduction, serverEnv } from "@/core/lib/env";
import { maskNationalId } from "@/core/users/national-id";

/**
 * The stored form of a doctor's national identity number (PA-CL-11): a keyed hash
 * for matching one doctor across clinics, and a masked copy for the clinic to see.
 * The number itself is never stored, logged or sent anywhere.
 *
 * Keyed (HMAC), not a plain hash: a CNIC has only 13 digits, so an unkeyed hash of
 * every possible number is a weekend's work and would turn a leaked table straight
 * back into numbers. With the key held outside the database, it cannot.
 */

// Development only — hashes made with it never match production's, which is fine:
// the two databases never meet.
const DEV_KEY = "flexicaai-development-national-id-key-not-for-production";

export class NationalIdSecretMissingError extends Error {
  constructor() {
    super("NATIONAL_ID_SECRET is not set");
  }
}

function key(): string {
  const k = serverEnv.NATIONAL_ID_SECRET;
  if (k) return k;
  // Fail closed in production (CLAUDE.md §10): saving under a guessable key would
  // quietly defeat the point of hashing.
  if (isProduction) throw new NationalIdSecretMissingError();
  return DEV_KEY;
}

export type StoredNationalId = {
  nationalIdCountry: string;
  nationalIdHash: string;
  nationalIdMasked: string;
};

/** Country + bare digits (from `parseNationalId`) → what the users row stores. */
export function storeNationalId(country: string, digits: string): StoredNationalId {
  const hash = createHmac("sha256", key()).update(`${country}:${digits}`).digest("hex");
  return {
    nationalIdCountry: country,
    nationalIdHash: hash,
    nationalIdMasked: maskNationalId(country, digits),
  };
}
