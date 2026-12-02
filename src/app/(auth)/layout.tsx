import type { ReactNode } from "react";
import { CalendarCheck, ClipboardList, HeartPulse, ReceiptText } from "lucide-react";
import { Logo } from "@/core/ui/logo";

/**
 * Shared shell for every credentials screen: login, forgot/reset password, and the
 * forced change-password step. Specialty-agnostic — it shows the platform brand,
 * never a specific module.
 *
 * This layout does NOT gate access; each page decides. Most are public, but
 * `/change-password` calls `requireUser()`, so don't read this shell as a promise
 * that anything under it is reachable signed-out.
 *
 * `app-root` opts these screens into the panel type system (globals.css) — the
 * credentials screens belong to the application, not to the marketing site.
 *
 * Redesigned 2026-12-03 (owner: "more aesthetic, modern, some sort of animation"): a
 * brand panel beside the form on a wide screen — slow-moving light, a heartbeat line,
 * drifting particles — and the card rising into place.
 *
 * It says only what EVERY clinic has (owner, 2026-12-03): this screen comes before
 * sign-in, so it cannot know the clinic, and a feature some clinics are without —
 * the AI scribe (switched per clinic), automatic WhatsApp — would be a promise the
 * product does not keep for them. All of it is CSS
 * (`auth-*` in globals.css): no script, so the sign-in form never waits on decoration,
 * and it all stops under prefers-reduced-motion. Values below are fixed, not random,
 * so the server and the browser draw the same thing.
 */

// A heartbeat trace (ECG), 320 × 48: flat, a small P wave, the spike, a T wave, flat.
const PULSE =
  "M0 30 H70 Q78 30 82 25 Q86 30 92 30 H104 L110 34 L120 4 L130 44 L136 30 H150 Q162 30 168 22 Q176 30 184 30 H320";
// Rising particles: left %, size px, duration s, delay s.
const PARTICLES: [number, number, number, number][] = [
  [8, 4, 18, 0], [17, 3, 23, 6], [26, 5, 20, 11], [38, 3, 26, 3], [47, 4, 19, 14],
  [56, 3, 24, 8], [64, 5, 21, 1], [73, 3, 27, 12], [81, 4, 18, 5], [90, 3, 22, 16],
];

const FEATURES = [
  { icon: CalendarCheck, title: "Appointments & queue", text: "Book the day, number each visit and print tokens." },
  { icon: ClipboardList, title: "Patient records", text: "History, clinical notes, prescriptions and treatment plans." },
  { icon: ReceiptText, title: "Billing & reports", text: "Invoices, payments, doctor shares and the day's takings." },
];

export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className="app-root relative flex min-h-screen overflow-hidden">
      {/* ── Brand panel (wide screens) ─────────────────────────────────────────── */}
      <aside
        aria-hidden="true"
        className="relative hidden w-[46%] max-w-[44rem] shrink-0 overflow-hidden bg-[linear-gradient(155deg,#061f44_0%,var(--brand-navy)_45%,#0a4a6e_100%)] text-white lg:flex lg:flex-col lg:justify-between"
      >
        {/* Moving light: three soft glows drifting on long, offset loops. */}
        <div className="pointer-events-none absolute inset-0">
          <div className="auth-drift absolute -top-24 -left-20 size-[30rem] rounded-full bg-[var(--brand-teal)] opacity-30 blur-[110px]" />
          <div
            className="auth-drift absolute top-1/3 -right-32 size-[26rem] rounded-full bg-[var(--brand-blue)] opacity-25 blur-[120px]"
            style={{ animationDelay: "-8s", animationDuration: "26s" }}
          />
          <div
            className="auth-drift absolute -bottom-32 left-1/4 size-[24rem] rounded-full bg-[#5eead4] opacity-15 blur-[120px]"
            style={{ animationDelay: "-15s", animationDuration: "30s" }}
          />
          {/* A fine dot grid, fading out towards the bottom. */}
          <div
            className="absolute inset-0 opacity-[0.13] [mask-image:linear-gradient(to_bottom,black,transparent_85%)]"
            style={{ backgroundImage: "radial-gradient(#fff 1px, transparent 1px)", backgroundSize: "22px 22px" }}
          />
          {PARTICLES.map(([left, size, dur, delay]) => (
            <span
              key={left}
              className="auth-float absolute -bottom-4 rounded-full bg-white"
              style={{ left: `${left}%`, width: size, height: size, animationDuration: `${dur}s`, animationDelay: `-${delay}s` }}
            />
          ))}
        </div>

        <div className="relative px-12 pt-12 xl:px-16">
          {/* White logo straight on the navy (owner, 2026-12-03). The light-on-dark art in
              /public is cut out with hard edges, so on navy its letters looked jagged;
              `logo-on-dark.png` is that art enlarged with its edges smoothed, and its
              tagline — a few pixels tall in the art — taken out and set here as text,
              under the wordmark where it was. */}
          <div className="relative w-64">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/logo-on-dark.png" alt="" width={960} height={238} className="h-auto w-full" />
            <span
              className="absolute flex items-center justify-center gap-1.5 text-[7.5px] leading-none font-semibold tracking-[0.16em] whitespace-nowrap text-white/85 uppercase"
              style={{ left: "24%", right: "0", top: "76%" }}
            >
              <span className="h-px w-3 bg-white/60" />
              AI-powered health management
              <span className="h-px w-3 bg-white/60" />
            </span>
          </div>
        </div>

        <div className="relative px-12 xl:px-16">
          <h2 className="auth-rise max-w-md text-[2.1rem] leading-[1.15] font-semibold tracking-[-0.02em]">
            Your clinic, organised.
            <span className="block bg-[linear-gradient(90deg,#5eead4,var(--brand-teal),#7dd3fc)] bg-clip-text text-transparent">
              From front desk to follow-up.
            </span>
          </h2>

          {/* A heartbeat, drawn and redrawn: health, without naming a feature. */}
          <div className="auth-rise mt-8 flex items-center gap-4" style={{ animationDelay: "0.12s" }}>
            <span className="relative flex size-11 shrink-0 items-center justify-center rounded-full bg-white/10 ring-1 ring-white/20">
              <span className="auth-pulse-ring absolute inset-0 rounded-full bg-[var(--brand-teal)]" />
              <HeartPulse className="relative size-5" />
            </span>
            <svg viewBox="0 0 320 48" className="h-10 w-64" fill="none" strokeLinecap="round" strokeLinejoin="round">
              <defs>
                <linearGradient id="auth-pulse-grad" x1="0" x2="1">
                  <stop offset="0" stopColor="#5eead4" stopOpacity="0.2" />
                  <stop offset="0.5" stopColor="#5eead4" />
                  <stop offset="1" stopColor="#7dd3fc" stopOpacity="0.2" />
                </linearGradient>
              </defs>
              <path d={PULSE} stroke="rgba(255,255,255,0.12)" strokeWidth={2} />
              <path d={PULSE} stroke="url(#auth-pulse-grad)" strokeWidth={2.5} pathLength={100} className="auth-ecg" />
            </svg>
          </div>

          <ul className="mt-10 space-y-4">
            {FEATURES.map((f, i) => (
              <li
                key={f.title}
                className="auth-rise flex gap-3.5 rounded-xl bg-white/[0.06] p-3.5 ring-1 ring-white/10 backdrop-blur-sm"
                style={{ animationDelay: `${0.22 + i * 0.1}s` }}
              >
                <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-[var(--brand-teal)]/20 text-[#5eead4]">
                  <f.icon className="size-[18px]" />
                </span>
                <span>
                  <span className="block text-sm font-semibold">{f.title}</span>
                  <span className="block text-[13px] leading-snug text-white/65">{f.text}</span>
                </span>
              </li>
            ))}
          </ul>
        </div>

        <p className="relative px-12 pb-10 text-xs text-white/45 xl:px-16">www.flexicaai.com</p>
      </aside>

      {/* ── The form ───────────────────────────────────────────────────────────── */}
      <main className="relative flex flex-1 items-center justify-center px-4 py-12">
        {/* A soft brand wash, now slowly moving; on a phone it is the only backdrop. */}
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10 overflow-hidden">
          <div className="auth-drift absolute -top-32 left-1/2 size-[34rem] -translate-x-1/2 rounded-full bg-[var(--brand-teal)] opacity-[0.10] blur-[110px]" />
          <div
            className="auth-drift absolute -right-24 -bottom-40 size-[30rem] rounded-full bg-[var(--brand-blue)] opacity-[0.08] blur-[120px]"
            style={{ animationDelay: "-10s", animationDuration: "28s" }}
          />
          <div
            className="absolute inset-0 opacity-[0.35] [mask-image:radial-gradient(ellipse_at_center,black,transparent_70%)] dark:opacity-[0.12]"
            style={{ backgroundImage: "radial-gradient(var(--border) 1px, transparent 1px)", backgroundSize: "20px 20px" }}
          />
        </div>

        <div className="auth-rise w-full max-w-[25rem]">
          {/* The logo sits above the card only where the brand panel is not shown. */}
          <div className="mb-7 flex justify-center lg:hidden">
            <Logo className="h-auto w-full max-w-[220px]" />
          </div>
          <div className="rounded-xl shadow-[0_24px_60px_-28px_rgba(8,41,87,0.35)]">{children}</div>
        </div>
      </main>
    </div>
  );
}
