import "server-only";

import { db } from "@/core/db";
import { aiUsage } from "@/core/db/schema";
import { getCostRates } from "@/core/admin/cost";
import type { ScribeUsage } from "@/core/ai/scribe-engine";
import { report } from "@/core/observability";

/**
 * AI usage metering — records the PAID calls of a scribe run for precise serving
 * cost (Owner Finance). One `whisper` row (audio seconds) + one `claude` row
 * (input/output tokens); each `cost_pkr` is SNAPSHOTTED at the rates live now, so a
 * later rate change never rewrites history. BEST-EFFORT — never throws / blocks the
 * scribe response (a metering hiccup must not fail a clinical note). See
 * `computeServingCost`, which sums these instead of the flat per-call estimate.
 */
export async function recordScribeUsage(args: {
  clinicId: string;
  visitId: string | null;
  usage: ScribeUsage;
}): Promise<void> {
  try {
    const rates = await getCostRates();
    const fx = rates.usdToPkr;
    const { audioSeconds, claude } = args.usage;

    const whisperUsd = (audioSeconds / 60) * rates.whisperMinuteCost;
    const claudeUsd =
      (claude.inputTokens / 1_000_000) * rates.claudeInputCost +
      (claude.outputTokens / 1_000_000) * rates.claudeOutputCost;

    await db.insert(aiUsage).values([
      {
        clinicId: args.clinicId,
        visitId: args.visitId,
        provider: "whisper",
        model: "whisper-1",
        audioSeconds: Math.round(audioSeconds),
        costPkr: Math.round(whisperUsd * fx),
      },
      {
        clinicId: args.clinicId,
        visitId: args.visitId,
        provider: "claude",
        model: claude.model,
        inputTokens: claude.inputTokens,
        outputTokens: claude.outputTokens,
        costPkr: Math.round(claudeUsd * fx),
      },
    ]);
  } catch (e) {
    // Metering feeds the company P&L: unrecorded usage silently UNDERSTATES what it
    // costs us to serve a clinic, so margins look better than they are.
    report(e, { op: "ai.recordScribeUsage", clinicId: args.clinicId, ids: { visitId: args.visitId } });
    // Metering is best-effort; swallow so the scribe response is never blocked.
  }
}

/**
 * One Claude call of the import file preparation: one `claude` row, no visit, tied to
 * its run — which is what keeps it OUT of the clinic's serving cost (the company pays
 * to onboard a clinic; owner, 2026-12-13). Same snapshot of today's rates, same
 * best-effort rule.
 */
export async function recordClaudeUsage(args: {
  clinicId: string;
  importRunId: string;
  usage: { model: string; inputTokens: number; outputTokens: number };
  op: string;
}): Promise<void> {
  try {
    const rates = await getCostRates();
    const usd =
      (args.usage.inputTokens / 1_000_000) * rates.claudeInputCost +
      (args.usage.outputTokens / 1_000_000) * rates.claudeOutputCost;
    await db.insert(aiUsage).values({
      clinicId: args.clinicId,
      visitId: null,
      importRunId: args.importRunId,
      provider: "claude",
      model: args.usage.model,
      inputTokens: args.usage.inputTokens,
      outputTokens: args.usage.outputTokens,
      costPkr: Math.round(usd * rates.usdToPkr),
    });
  } catch (e) {
    report(e, { op: args.op, clinicId: args.clinicId });
  }
}
