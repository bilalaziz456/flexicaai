import type { ReactNode } from "react";
import { CalendarCheck, ClipboardList, HeartPulse, ReceiptText, ShieldCheck } from "lucide-react";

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
 * On a phone or tablet (2026-12-04) the same brand is a header above the form, and the
 * form rises over its edge — a sheet on a phone, a floating card on a tablet.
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
    <div className="app-root relative flex min-h-screen overflow-hidden max-lg:min-h-dvh max-lg:flex-col">
      {/* ── Brand panel (wide screens) ─────────────────────────────────────────── */}
      <aside
        aria-hidden="true"
        className="relative hidden w-[46%] max-w-[44rem] shrink-0 overflow-hidden bg-[linear-gradient(155deg,#061f44_0%,var(--brand-navy)_45%,#0a4a6e_100%)] text-white lg:flex lg:flex-col lg:justify-between"
      >
        <BrandBackdrop />

        <div className="relative px-12 pt-12 xl:px-16">
          <WhiteLogo className="w-64" />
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

      {/* ── Phone / tablet header (owner, 2026-12-04: "more aesthetic and modern") ──
          The computer's brand panel, turned into a header: the same navy, moving light,
          particles and heartbeat, so the first thing a phone shows is the brand rather
          than a lone card on a pale wash. The form rises over its lower edge. */}
      <header
        aria-hidden="true"
        className="relative shrink-0 overflow-hidden bg-[linear-gradient(160deg,#061f44_0%,var(--brand-navy)_50%,#0a4a6e_100%)] px-6 pt-[max(2.75rem,env(safe-area-inset-top))] pb-16 text-white md:px-12 md:pt-16 md:pb-36 lg:hidden"
      >
        <BrandBackdrop />
        <div className="relative z-10 mx-auto flex max-w-xl flex-col items-center text-center">
          <WhiteLogo className="auth-rise w-52 md:w-64" />
          <h2
            className="auth-rise mt-8 text-[1.55rem] leading-[1.18] font-semibold tracking-[-0.02em] md:mt-12 md:text-[2.2rem]"
            style={{ animationDelay: "0.08s" }}
          >
            Your clinic, organised.
            <span className="block bg-[linear-gradient(90deg,#5eead4,var(--brand-teal),#7dd3fc)] bg-clip-text text-transparent">
              From front desk to follow-up.
            </span>
          </h2>
          <svg
            viewBox="0 0 320 48"
            className="auth-rise mt-5 h-8 w-56 md:h-10 md:w-72"
            style={{ animationDelay: "0.16s" }}
            fill="none"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d={PULSE} stroke="rgba(255,255,255,0.12)" strokeWidth={2} />
            <path d={PULSE} stroke="url(#auth-pulse-grad-m)" strokeWidth={2.5} pathLength={100} className="auth-ecg" />
            <defs>
              <linearGradient id="auth-pulse-grad-m" x1="0" x2="1">
                <stop offset="0" stopColor="#5eead4" stopOpacity="0.2" />
                <stop offset="0.5" stopColor="#5eead4" />
                <stop offset="1" stopColor="#7dd3fc" stopOpacity="0.2" />
              </linearGradient>
            </defs>
          </svg>
          {/* Tablet only: the three things every clinic has, as pills. */}
          <ul className="mt-8 hidden flex-wrap justify-center gap-2.5 md:flex">
            {FEATURES.map((f, i) => (
              <li
                key={f.title}
                className="auth-rise flex items-center gap-2 rounded-full bg-white/[0.08] py-2 pr-4 pl-2.5 text-sm font-medium ring-1 ring-white/15 backdrop-blur-sm"
                style={{ animationDelay: `${0.22 + i * 0.08}s` }}
              >
                <span className="flex size-7 items-center justify-center rounded-full bg-[var(--brand-teal)]/25 text-[#5eead4]">
                  <f.icon className="size-4" />
                </span>
                {f.title}
              </li>
            ))}
          </ul>
        </div>
      </header>

      {/* ── The form ───────────────────────────────────────────────────────────── */}
      {/* Phone: a sheet rising over the header, edge to edge. Tablet: a floating card
          overlapping it. Computer: centred beside the brand panel, as before. */}
      <main className="relative flex flex-1 items-center justify-center px-4 py-12 max-lg:z-10 max-lg:items-start max-md:-mt-8 max-md:rounded-t-[1.75rem] max-md:bg-background max-md:px-1 max-md:pt-8 max-md:pb-[max(2rem,env(safe-area-inset-bottom))] max-md:shadow-[0_-16px_40px_-20px_rgba(6,31,68,0.45)] md:max-lg:-mt-28 md:max-lg:pt-0">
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

        <div className="auth-rise w-full max-w-[25rem] md:max-lg:max-w-[28rem]">
          {/* The logo is in the brand header / panel on every size now. */}
          <div className="rounded-xl shadow-[0_24px_60px_-28px_rgba(8,41,87,0.35)] max-md:shadow-none max-md:**:data-[slot=card]:border-0 max-md:**:data-[slot=card]:bg-transparent max-md:**:data-[slot=card]:[box-shadow:none] max-md:**:data-[slot=card-title]:text-2xl md:max-lg:rounded-[1.75rem] md:max-lg:shadow-[0_30px_80px_-30px_rgba(6,31,68,0.55)]">
            {children}
          </div>
          {/* Phone / tablet: a quiet line under the form. */}
          <p className="mt-6 flex items-center justify-center gap-1.5 text-xs text-muted-foreground lg:hidden">
            <ShieldCheck className="size-3.5" aria-hidden="true" />
            Secure sign-in · www.flexicaai.com
          </p>
        </div>
      </main>
    </div>
  );
}

/** The brand panel's moving light, dot grid and rising particles — the computer's panel
 *  and the phone / tablet header share it. */
function BrandBackdrop() {
  return (
    <>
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
    </>
  );
}

/** The white logo on navy, with its tagline set as text (see the note inside). */
function WhiteLogo({ className }: { className?: string }) {
  return (
    <div className={className}>
          {/* White logo straight on the navy (owner, 2026-12-03). The light-on-dark art in
              /public is cut out with hard edges, so on navy its letters looked jagged;
              `logo-on-dark.png` is that art enlarged with its edges smoothed, and its
              tagline — a few pixels tall in the art — taken out and set here as text,
              under the wordmark where it was. */}
          <div className="relative w-full [container-type:inline-size]">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/logo-on-dark.png" alt="" width={960} height={238} className="h-auto w-full" />
            <span
              className="absolute flex items-center justify-center gap-1.5 text-[2.93cqw] leading-none font-semibold tracking-[0.16em] whitespace-nowrap text-white/85 uppercase"
              style={{ left: "24%", right: "0", top: "76%" }}
            >
              <span className="h-px w-3 bg-white/60" />
              AI-powered health management
              <span className="h-px w-3 bg-white/60" />
            </span>
          </div>
    </div>
  );
}
