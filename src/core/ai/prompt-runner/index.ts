import "server-only";

import Anthropic from "@anthropic-ai/sdk";
import { serverEnv } from "@/core/lib/env";

/**
 * Generic prompt runner — CORE. Runs a system prompt + user text through Claude
 * and returns parsed JSON. It knows nothing about dental/derma; callers supply
 * the specialty prompt (CLAUDE.md §8). Kept tiny and provider-specific on
 * purpose: the ONE place the Anthropic SDK is used for structured generation.
 */

// Scribe model — quality matters (CLAUDE.md §8). Sonnet 5.5 since 2026-12-06 (was
// Sonnet 4.6), after a side-by-side on made-up dictations: notes as good or better,
// ~2× faster (4 s vs 8 s), ~25% cheaper ($2 / $10 per MTok vs $3 / $15). It always
// thinks; effort "medium" was as fast as "low" and named medicines more cleanly.
// The shape is still constrained by the prompt and parsed defensively below.
const SCRIBE_MODEL = "claude-sonnet-5-5";
const SCRIBE_EFFORT = "medium" as const;
const SCRIBE_MAX_TOKENS = 16_000;

/**
 * The cheap model, for CLASSIFICATION only — working out what an inbound WhatsApp
 * message is asking for (`core/ai/chat-engine`). CLAUDE.md §8: a cheaper model for
 * simple WhatsApp handling, explicitly NOT for clinical text.
 *
 * It is safe to use a small model here precisely because of what the caller does with
 * the answer: the classification only ever selects a lookup or produces a suggestion
 * the patient must confirm. It never writes, never composes a figure, and never
 * answers a clinical question. See docs/whatsapp-ai-plan.md.
 */
//
// Claude Haiku 5.5 since 2026-12-06 (was Haiku 4.5): cheaper ($0.10 / $0.50 per MTok
// vs $1 / $5) and better at following instructions. It THINKS by default, and the
// thinking counts toward max_tokens, so its caller runs it at effort "low" with room
// to spare (chat-engine). It also refuses temperature / prefill, which we never send.
export const CHAT_MODEL = "claude-haiku-5-5";

/**
 * Hard ceiling on one Claude call. The SDK's default is 10 MINUTES with 2 automatic
 * retries — i.e. a hung provider could hold a request open for half an hour. That is
 * far longer than any hosting platform will keep the function alive, so the caller
 * never gets to handle it: the platform kills the invocation and the doctor sees a
 * generic failure with the audio already stored and the API already billed.
 *
 * 90s is generous for a note-sized completion. `maxRetries: 1` keeps one retry for a
 * transient 429/5xx while bounding the worst case to ~3 minutes, which fits inside
 * the scribe route's `maxDuration`. Budgeted alongside Whisper — see
 * `scribe-engine/index.ts`.
 */
const CLAUDE_TIMEOUT_MS = 90_000;
const CLAUDE_MAX_RETRIES = 1;

export class MissingApiKeyError extends Error {}
/**
 * A provider call exceeded its time budget — distinct from a provider *error*, and
 * the one failure worth retrying on the same input. Declared here (not in the engine)
 * so the Anthropic SDK's own timeout type never has to leak past this module: this is
 * the ONE place the SDK is imported, and callers stay provider-agnostic.
 */
export class AiTimeoutError extends Error {}
export class AiParseError extends Error {
  constructor(
    message: string,
    readonly raw: string,
  ) {
    super(message);
  }
}

let client: Anthropic | null = null;
function getClient(): Anthropic {
  if (!serverEnv.ANTHROPIC_API_KEY) {
    throw new MissingApiKeyError(
      "ANTHROPIC_API_KEY is not set. Add it to .env.local to use the AI scribe.",
    );
  }
  client ??= new Anthropic({
    apiKey: serverEnv.ANTHROPIC_API_KEY,
    timeout: CLAUDE_TIMEOUT_MS,
    maxRetries: CLAUDE_MAX_RETRIES,
  });
  return client;
}

/**
 * Extract the first balanced JSON object from a string. The prompt asks for
 * pure JSON, but models occasionally wrap it in prose or code fences — this
 * recovers the object instead of failing outright.
 */
function extractJson(text: string): string {
  const start = text.indexOf("{");
  if (start === -1) throw new AiParseError("No JSON object in model output", text);
  let depth = 0;
  let inStr = false;
  let escaped = false;
  for (let i = start; i < text.length; i++) {
    const c = text[i];
    if (inStr) {
      if (escaped) escaped = false;
      else if (c === "\\") escaped = true;
      else if (c === '"') inStr = false;
    } else if (c === '"') inStr = true;
    else if (c === "{") depth++;
    else if (c === "}" && --depth === 0) return text.slice(start, i + 1);
  }
  throw new AiParseError("Unbalanced JSON in model output", text);
}

/**
 * Run a JSON prompt and return the parsed object plus the raw model text (kept
 * for the accuracy flywheel — CLAUDE.md §8).
 */
/** Token usage of a Claude call — for precise cost metering (core/ai/usage.ts). */
export type ClaudeUsage = { model: string; inputTokens: number; outputTokens: number };

export async function runJsonPrompt<T = Record<string, unknown>>(args: {
  system: string;
  user: string;
  maxTokens?: number;
  /** Defaults to the scribe model. `CHAT_MODEL` for classification (CLAUDE.md §8). */
  model?: string;
  /** How hard the model thinks; omitted = the model's default. */
  effort?: "low" | "medium" | "high";
}): Promise<{ data: T; raw: string; usage: ClaudeUsage }> {
  const model = args.model ?? SCRIBE_MODEL;
  const isScribe = model === SCRIBE_MODEL;
  let message: Anthropic.Beta.BetaMessage;
  try {
    message = await getClient().beta.messages.create({
      model,
      // The scribe thinks before it writes, and the thinking counts toward this cap,
      // so it gets room a long multi-tooth dictation will not reach (~1k tokens seen).
      max_tokens: args.maxTokens ?? (isScribe ? SCRIBE_MAX_TOKENS : 4096),
      ...((args.effort ?? (isScribe ? SCRIBE_EFFORT : undefined))
        ? { output_config: { effort: args.effort ?? SCRIBE_EFFORT } }
        : {}),
      // Sonnet 5.5's safety classifiers can decline a request; on the scribe, the API
      // then re-runs it on Claude Sonnet 5 inside the same call rather than leaving
      // the doctor with a failed note (the only fallback Sonnet 5.5 accepts in the
      // list form this SDK version types). Haiku has no server-side fallback.
      ...(isScribe ? { betas: ["server-side-fallback-2026-07-01"], fallbacks: [{ model: "claude-sonnet-5" }] } : {}),
      system: args.system,
      messages: [{ role: "user", content: args.user }],
    });
  } catch (e) {
    // Translate the SDK's timeout into our provider-agnostic one so callers never
    // need to know which vendor they're talking to. Everything else propagates.
    if (e instanceof Anthropic.APIConnectionTimeoutError) {
      throw new AiTimeoutError("The note generator timed out. Please try again.");
    }
    throw e;
  }

  // Whole chain declined (fallback included): a clear failure, never an empty note.
  if (message.stop_reason === "refusal") {
    throw new AiParseError("The note generator declined this dictation. Please try again or type the note.", "");
  }

  // Read by TYPE: a thinking model's response can begin with thinking blocks.
  const raw = message.content
    .filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === "text")
    .map((b) => b.text)
    .join("")
    .trim();

  const usage: ClaudeUsage = {
    // The model that actually answered — a fallback is billed at its own rates.
    model: message.model ?? model,
    inputTokens: message.usage?.input_tokens ?? 0,
    outputTokens: message.usage?.output_tokens ?? 0,
  };

  let data: T;
  try {
    data = JSON.parse(extractJson(raw)) as T;
  } catch (e) {
    if (e instanceof AiParseError) throw e;
    throw new AiParseError("Model returned malformed JSON", raw);
  }
  return { data, raw, usage };
}

/* ────────────────────────────────────────────────────────────────────────────
 * Reading a clinic's files for import (owner, 2026-12-13) — core/admin/import/ai-prepare.
 *
 * Same model and fallback as the scribe, so its usage is metered at the rates the
 * cost settings already hold for it. Different budget: a page of a register can be
 * hundreds of rows, so the answer is STREAMED (no HTTP timeout on a long reply) with
 * room for 64k tokens, and each call may take minutes. The shape is enforced by the
 * API (structured outputs), not just asked for.
 */
const IMPORT_TIMEOUT_MS = 8 * 60_000;
const IMPORT_MAX_TOKENS = 64_000;

let importClient: Anthropic | null = null;
function getImportClient(): Anthropic {
  if (!serverEnv.ANTHROPIC_API_KEY) {
    throw new MissingApiKeyError("ANTHROPIC_API_KEY is not set. Add it to .env.local to prepare files with AI.");
  }
  importClient ??= new Anthropic({ apiKey: serverEnv.ANTHROPIC_API_KEY, timeout: IMPORT_TIMEOUT_MS, maxRetries: CLAUDE_MAX_RETRIES });
  return importClient;
}

/** One piece of what the model is shown: text, a PDF, or a picture. */
export type PromptPart =
  | { kind: "text"; text: string }
  | { kind: "pdf"; base64: string; title?: string }
  | { kind: "image"; base64: string; mediaType: "image/jpeg" | "image/png" | "image/webp" };

export async function runStructuredPrompt<T>(args: {
  system: string;
  parts: PromptPart[];
  /** JSON Schema the answer must match (structured outputs). */
  schema: Record<string, unknown>;
}): Promise<{ data: T; usage: ClaudeUsage }> {
  const content: Anthropic.Beta.BetaContentBlockParam[] = args.parts.map((p) =>
    p.kind === "text"
      ? { type: "text", text: p.text }
      : p.kind === "pdf"
        ? { type: "document", source: { type: "base64", media_type: "application/pdf", data: p.base64 }, ...(p.title ? { title: p.title } : {}) }
        : { type: "image", source: { type: "base64", media_type: p.mediaType, data: p.base64 } },
  );
  let message: Anthropic.Beta.BetaMessage;
  try {
    message = await getImportClient()
      .beta.messages.stream({
        model: SCRIBE_MODEL,
        max_tokens: IMPORT_MAX_TOKENS,
        output_config: { effort: "medium", format: { type: "json_schema", schema: args.schema } },
        betas: ["server-side-fallback-2026-07-01"],
        fallbacks: [{ model: "claude-sonnet-5" }],
        system: args.system,
        messages: [{ role: "user", content }],
      })
      .finalMessage();
  } catch (e) {
    if (e instanceof Anthropic.APIConnectionTimeoutError) throw new AiTimeoutError("Reading the file took too long.");
    throw e;
  }
  if (message.stop_reason === "refusal") throw new AiParseError("The AI declined to read this file.", "");
  if (message.stop_reason === "max_tokens") throw new AiParseError("The file has more rows than one reading can return.", "");
  const raw = message.content
    .filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === "text")
    .map((b) => b.text)
    .join("")
    .trim();
  const usage: ClaudeUsage = {
    model: message.model ?? SCRIBE_MODEL,
    inputTokens: message.usage?.input_tokens ?? 0,
    outputTokens: message.usage?.output_tokens ?? 0,
  };
  try {
    return { data: JSON.parse(raw) as T, usage };
  } catch {
    throw new AiParseError("The AI returned an answer that could not be read.", raw);
  }
}
