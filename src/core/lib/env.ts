import { z } from "zod";

/**
 * Centralised, validated environment access.
 *
 * WHY: reading process.env directly scatters typos and missing-var bugs across
 * the codebase. We validate once here and fail fast with a clear message.
 *
 * With local Postgres there are NO public (browser) env vars — the browser
 * never talks to the database. Everything here is server-only; never import
 * this into a Client Component.
 */

const serverSchema = z.object({
  // Postgres connection string, e.g.
  // postgres://postgres:password@localhost:5432/flexicaai
  DATABASE_URL: z.string().min(1, "DATABASE_URL is required"),
  NODE_ENV: z
    .enum(["development", "test", "production"])
    .default("development"),
  // AI keys — OPTIONAL so the app still boots without them. The scribe route
  // fails with a clear message if a call is attempted and its key is missing.
  ANTHROPIC_API_KEY: z.string().optional(), // Claude (note generation)
  OPENAI_API_KEY: z.string().optional(), // Whisper (transcription) — separate provider
  // WHERE speech-to-text goes (2026-10-20). Unset = OpenAI's Whisper, exactly as before.
  // Set to an OpenAI-compatible server — a self-hosted Speaches, e.g.
  // http://127.0.0.1:8000/v1 — to keep patient audio on our own machine; then no
  // OpenAI key is needed. WHISPER_MODEL names the model that server should use.
  WHISPER_BASE_URL: z.string().url().optional(),
  WHISPER_MODEL: z.string().min(1).optional(),
  // How long to wait for a transcript. A self-hosted model on a CPU is far slower than
  // OpenAI's. CAPPED at 12 minutes so it stays inside the scribe's 15-minute stall
  // sweep (core/ai/scribe-job.ts), which would otherwise fail a run still working.
  WHISPER_TIMEOUT_MS: z.coerce.number().int().min(10_000).max(720_000).optional(),
  // Where uploaded files live on the server's PERSISTENT disk (audio, attachments,
  // avatars, clinic logos). Relative to the project root, gitignored. On the Linux
  // deployment point this at a durable path outside the deploy directory (e.g.
  // /var/lib/flexicaai/storage) so a redeploy can't wipe it. BACK IT UP TOGETHER
  // WITH POSTGRES — they are one unit: a DB restore without the matching files
  // leaves rows pointing at attachments that no longer exist. (CLAUDE.md §2a.)
  STORAGE_DIR: z.string().default("./storage"),

  // Absolute base URL of this app — used to build public links (e.g. a
  // prescription PDF link sent over WhatsApp).
  APP_URL: z.string().url().default("http://localhost:3000"),

  // WhatsApp via AiSensy (WhatsApp Business API provider). OPTIONAL — the app
  // boots without it; send calls fail with a clear message and messages are
  // still logged (queued) so nothing is lost.
  AISENSY_API_KEY: z.string().optional(),
  AISENSY_API_URL: z
    .string()
    .url()
    .default("https://backend.aisensy.com/campaign/t1/api/v2"),
  // AiSensy campaign (maps to an approved template) used to deliver prescriptions.
  AISENSY_RX_CAMPAIGN: z.string().default("prescription"),
  // AiSensy campaign used for recall reminders (Step 10).
  AISENSY_RECALL_CAMPAIGN: z.string().default("recall_reminder"),
  // AiSensy campaign used to tell a patient their appointment was cancelled.
  AISENSY_CANCEL_CAMPAIGN: z.string().default("appointment_cancelled"),
  // AiSensy campaign confirming a booked appointment (with doctor/hours/fee).
  AISENSY_BOOKING_CAMPAIGN: z.string().default("appointment_booked"),
  // AiSensy campaign for the day-before appointment reminder.
  AISENSY_REMINDER_CAMPAIGN: z.string().default("appointment_reminder"),
  // AiSensy campaign for replies to a patient's WhatsApp reschedule request.
  AISENSY_RESCHEDULE_CAMPAIGN: z.string().default("reschedule_reply"),
  // AiSensy campaign for replies to a patient's WhatsApp booking request.
  AISENSY_BOOKING_REPLY_CAMPAIGN: z.string().default("booking_reply"),
  // AiSensy campaign to deliver an invoice / bill summary to a patient on WhatsApp.
  AISENSY_INVOICE_CAMPAIGN: z.string().default("invoice"),
  // AiSensy campaign for the "your crown/denture is ready" lab notification.
  AISENSY_LAB_CAMPAIGN: z.string().default("lab_ready"),
  // ---- WhatsApp via Meta Cloud API (multi-number; per-clinic sender) ----
  // Provider switch: "aisensy" (default, current single-number account) or
  // "cloud" (Meta Cloud API — one WABA token, a per-clinic phone_number_id chooses
  // the sending number). See docs/whatsapp-cloud-plan.md. OPTIONAL — unset = the
  // app boots and behaves exactly as before.
  WHATSAPP_PROVIDER: z.enum(["aisensy", "cloud"]).default("aisensy"),
  // System-user access token for the WABA (controls every clinic number). Optional.
  WHATSAPP_CLOUD_TOKEN: z.string().optional(),
  // The WhatsApp Business Account id that holds the clinic numbers + templates.
  WHATSAPP_WABA_ID: z.string().optional(),
  // Graph API version used for the Cloud API calls, e.g. "v21.0".
  WHATSAPP_API_VERSION: z.string().default("v21.0"),
  // Token echoed back on the Cloud API webhook verification (GET hub.challenge).
  WHATSAPP_VERIFY_TOKEN: z.string().optional(),
  // Meta App Secret — verifies the X-Hub-Signature-256 on inbound Cloud webhooks.
  // PRODUCTION-REQUIRED (see the note at the bottom of this file): when set, a
  // bad/missing signature is rejected; unset, the webhook accepts payloads in dev and
  // REFUSES them in production rather than trusting an unsigned caller.
  WHATSAPP_APP_SECRET: z.string().optional(),

  // Secret protecting the cron endpoints. System cron / systemd timers send it as
  // `Authorization: Bearer <CRON_SECRET>` (CLAUDE.md §2a). PRODUCTION-REQUIRED —
  // unset, every cron route answers 503 rather than running unprotected
  // (`core/security/cron.ts`).
  CRON_SECRET: z.string().optional(),
  // Shared secret AiSensy includes (?token=) when calling our inbound webhook.
  // PRODUCTION-REQUIRED — the webhook already 401s when this is unset.
  WHATSAPP_WEBHOOK_TOKEN: z.string().optional(),

  // HMAC secret for signing public, unguessable links (prescription PDFs sent
  // over WhatsApp). OPTIONAL — without it, public links are disabled.
  LINK_SIGNING_SECRET: z.string().optional(),

  // HMAC key for a doctor's national identity number (PA-CL-11): the number is
  // stored only as this keyed hash, so a copy of the database alone cannot be
  // searched for it. PRODUCTION-REQUIRED — without it the number cannot be saved
  // (the doctor form says so). Never change it once set: every saved hash would stop
  // matching. Development falls back to a fixed key (core/users/national-id-hash.ts).
  NATIONAL_ID_SECRET: z.string().min(32).optional(),

  // ---- Email (SMTP) — transactional email (password reset). OPTIONAL: without
  // host+user+pass the channel no-ops (logs), so the app boots the same. Works with
  // any SMTP provider (SES / Resend / Postmark / …). Go-live = set these at §Z. ----
  SMTP_HOST: z.string().optional(),
  SMTP_PORT: z.coerce.number().default(587),
  SMTP_USER: z.string().optional(),
  SMTP_PASS: z.string().optional(),
  SMTP_SECURE: z
    .enum(["true", "false"])
    .default("false")
    .transform((v) => v === "true"),
  // The From header, e.g. "FlexicaAI <flexicaai@gmail.com>". Falls back to SMTP_USER.
  EMAIL_FROM: z.string().optional(),
  // ---- Email via the Gmail API (HTTPS, port 443) — for a host that blocks the SMTP
  // ports. When all three are set this is used INSTEAD of SMTP. The refresh token
  // comes from `npm run email:gmail-token` (core/notifications/gmail-api.ts). ----
  GMAIL_CLIENT_ID: z.string().optional(),
  GMAIL_CLIENT_SECRET: z.string().optional(),
  GMAIL_REFRESH_TOKEN: z.string().optional(),

  // ---- Observability (core/observability) ----
  // Lowest severity to emit. "error" quietens routine warnings in a noisy prod;
  // "info" (the default) keeps the operational breadcrumbs.
  LOG_LEVEL: z.enum(["error", "warn", "info"]).default("info"),
  // OPTIONAL external error sink. Every report is ALWAYS written to stdout/stderr as
  // structured JSON (which every host already collects), so this is purely additive:
  // set it to a Sentry/Betterstack/Slack-style ingest URL and reports are POSTed
  // there too, fire-and-forget with a 3s timeout. Unset = local logs only.
  OBSERVABILITY_WEBHOOK_URL: z.string().url().optional(),
});

export const serverEnv = serverSchema.parse({
  DATABASE_URL: process.env.DATABASE_URL,
  NODE_ENV: process.env.NODE_ENV,
  ANTHROPIC_API_KEY: process.env.ANTHROPIC_API_KEY,
  OPENAI_API_KEY: process.env.OPENAI_API_KEY,
  WHISPER_BASE_URL: process.env.WHISPER_BASE_URL || undefined,
  WHISPER_MODEL: process.env.WHISPER_MODEL || undefined,
  WHISPER_TIMEOUT_MS: process.env.WHISPER_TIMEOUT_MS || undefined,
  STORAGE_DIR: process.env.STORAGE_DIR,
  APP_URL: process.env.APP_URL,
  AISENSY_API_KEY: process.env.AISENSY_API_KEY,
  AISENSY_API_URL: process.env.AISENSY_API_URL,
  AISENSY_RX_CAMPAIGN: process.env.AISENSY_RX_CAMPAIGN,
  AISENSY_RECALL_CAMPAIGN: process.env.AISENSY_RECALL_CAMPAIGN,
  AISENSY_CANCEL_CAMPAIGN: process.env.AISENSY_CANCEL_CAMPAIGN,
  AISENSY_BOOKING_CAMPAIGN: process.env.AISENSY_BOOKING_CAMPAIGN,
  AISENSY_REMINDER_CAMPAIGN: process.env.AISENSY_REMINDER_CAMPAIGN,
  AISENSY_RESCHEDULE_CAMPAIGN: process.env.AISENSY_RESCHEDULE_CAMPAIGN,
  AISENSY_BOOKING_REPLY_CAMPAIGN: process.env.AISENSY_BOOKING_REPLY_CAMPAIGN,
  AISENSY_INVOICE_CAMPAIGN: process.env.AISENSY_INVOICE_CAMPAIGN,
  AISENSY_LAB_CAMPAIGN: process.env.AISENSY_LAB_CAMPAIGN,
  WHATSAPP_PROVIDER: process.env.WHATSAPP_PROVIDER,
  WHATSAPP_CLOUD_TOKEN: process.env.WHATSAPP_CLOUD_TOKEN,
  WHATSAPP_WABA_ID: process.env.WHATSAPP_WABA_ID,
  WHATSAPP_API_VERSION: process.env.WHATSAPP_API_VERSION,
  WHATSAPP_VERIFY_TOKEN: process.env.WHATSAPP_VERIFY_TOKEN,
  WHATSAPP_APP_SECRET: process.env.WHATSAPP_APP_SECRET,
  CRON_SECRET: process.env.CRON_SECRET,
  WHATSAPP_WEBHOOK_TOKEN: process.env.WHATSAPP_WEBHOOK_TOKEN,
  LINK_SIGNING_SECRET: process.env.LINK_SIGNING_SECRET,
  NATIONAL_ID_SECRET: process.env.NATIONAL_ID_SECRET,
  SMTP_HOST: process.env.SMTP_HOST,
  SMTP_PORT: process.env.SMTP_PORT,
  SMTP_USER: process.env.SMTP_USER,
  SMTP_PASS: process.env.SMTP_PASS,
  SMTP_SECURE: process.env.SMTP_SECURE,
  EMAIL_FROM: process.env.EMAIL_FROM,
  GMAIL_CLIENT_ID: process.env.GMAIL_CLIENT_ID,
  GMAIL_CLIENT_SECRET: process.env.GMAIL_CLIENT_SECRET,
  GMAIL_REFRESH_TOKEN: process.env.GMAIL_REFRESH_TOKEN,
  LOG_LEVEL: process.env.LOG_LEVEL,
  OBSERVABILITY_WEBHOOK_URL: process.env.OBSERVABILITY_WEBHOOK_URL,
});

export const isProduction = serverEnv.NODE_ENV === "production";

/**
 * PRODUCTION-REQUIRED SECRETS — and why they are `optional()` above anyway.
 *
 * Three vars guard endpoints the public internet can reach:
 *   • CRON_SECRET           → every /api/cron/* route      (core/security/cron.ts)
 *   • WHATSAPP_WEBHOOK_TOKEN → /api/whatsapp/webhook       (AiSensy inbound)
 *   • WHATSAPP_APP_SECRET   → /api/whatsapp/cloud          (Meta signature)
 *
 * Each is enforced at the REQUEST boundary — unset in production, those routes
 * refuse the call (503/401) instead of degrading into an open endpoint. We
 * deliberately do NOT mark them required in the schema: this module is imported
 * during `next build`, which runs with NODE_ENV=production, so a required var would
 * fail the BUILD on any machine that doesn't carry production secrets (CI, a local
 * `npm run build`). Failing the request is loud enough and can't brick a deploy.
 */
