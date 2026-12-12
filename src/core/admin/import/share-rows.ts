import { parseAmount } from "./types";

/**
 * Doctor shares in an import (owner, 2026-12-13) — the PURE rules, shared by the
 * Import page and the AI file preparation so a share reads the same in both.
 * Client-safe: no DB. docs/import-plan.md §11.
 *
 * We store a share as a whole percent, 0–100 (docs/doctor-shares-plan.md). Old systems
 * write it many ways; each is read only where the reading is certain, and anything
 * worked out says so on the row.
 */
export type ShareReading = { pct: number; warning?: string } | { error: string } | { blank: true };

// "%", and the words old systems print instead: "70.0percentage", "70 percent",
// "70 pct", "70 %age", "70 per cent" (a clinic's PDF, 2026-12-13).
const PERCENT_WORD = /(%\s*age|per\s*cent(age)?|pct|%)/gi;

export function parseSharePct(raw: string, priceRaw?: string): ShareReading {
  const t = (raw ?? "").trim();
  if (!t) return { blank: true };

  // "60/40", "60:40", "60-40" — a split. Which side is the doctor's is a convention,
  // not a fact, so the first number is taken and the row says so.
  const split = /^(\d{1,3}(?:\.\d+)?)\s*%?\s*[/:-]\s*(\d{1,3}(?:\.\d+)?)\s*%?$/.exec(t.replace(PERCENT_WORD, "%"));
  if (split) {
    const a = Number(split[1]);
    const b = Number(split[2]);
    if (a <= 100 && b <= 100 && Math.abs(a + b - 100) < 0.01) {
      return { pct: Math.round(a), warning: `"${t}" read as ${Math.round(a)}% for the doctor — check it is not the clinic's part` };
    }
    return { error: `Share "${t}" could not be read` };
  }

  const isRupees = /(rs\.?|pkr|\/-)/i.test(t);
  const isPercent = new RegExp(PERCENT_WORD.source, "i").test(t);
  const n = Number(t.replace(PERCENT_WORD, "").replace(/(rs\.?|pkr|\/-)/gi, "").replace(/[,\s]/g, ""));
  if (!Number.isFinite(n) || n < 0) return { error: `Share "${t}" could not be read` };

  // A share in RUPEES ("Rs 1,500", or a plain number bigger than 100) is a percent of
  // the procedure's price — only when the price is known.
  if (isRupees || (!isPercent && n > 100)) {
    const price = parseAmount(priceRaw ?? "");
    if (!price || price <= 0) return { error: `Share "${t}" is in rupees — add the procedure's price (price column) or type a percent` };
    if (n > price) return { error: `Share "${t}" is more than the price (Rs ${price})` };
    const pct = Math.round((n / price) * 100);
    return { pct, warning: `Worked out from Rs ${n} of Rs ${price} = ${pct}%` };
  }

  if (n > 100) return { error: `Share "${t}" is over 100%` };
  const pct = Math.round(n);
  return pct !== n ? { pct, warning: `Share "${t}" rounded to ${pct}%` } : { pct };
}

/** "Dr. Faisal  Karim" → "faisal karim": how a doctor or a procedure is matched by name. */
export function matchName(s: string): string {
  return (s ?? "")
    .trim()
    .toLowerCase()
    .replace(/^(dr|prof|mr|mrs|ms)\.?\s+/, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}
