"use client";

import { BarChart3, CalendarDays, Menu, MessageCircle, Mic, Receipt, Users, X, type LucideIcon } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { WHATSAPP_URL } from "../../lib/contact";
import { FEATURE_LINKS, LOGIN_PATH, MAIN_NAV, featurePath, type FeatureSlug } from "../../lib/nav";
import { ButtonLink, cx } from "../ui";

/** The menu's icon per feature page (the menu is the only place they appear together). */
const FEATURE_ICON: Record<FeatureSlug, LucideIcon> = {
  "patient-management": Users,
  "appointment-management": CalendarDays,
  "ai-scribe": Mic,
  "whatsapp-integration": MessageCircle,
  "clinic-analytics": BarChart3,
  "billing-and-payments": Receipt,
};

/**
 * Site header. Every page opens on a dark band, so the header is always light-on-dark:
 * transparent over the hero, a frosted navy bar once the page scrolls.
 */
export function Header() {
  const [scrolled, setScrolled] = useState(false);
  const [open, setOpen] = useState(false);
  const pathname = usePathname();
  const menuButton = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 12);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  // Close the menu on navigation (React's "adjust state on prop change" pattern).
  const [lastPath, setLastPath] = useState(pathname);
  if (pathname !== lastPath) {
    setLastPath(pathname);
    setOpen(false);
  }

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        menuButton.current?.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
    };
  }, [open]);

  const isActive = (href: string) => (href === "/features" ? pathname === href : pathname.startsWith(href));

  return (
    <header
      className={cx(
        "fixed inset-x-0 top-0 z-50 transition-[background-color,border-color,backdrop-filter] duration-500",
        scrolled || open
          ? "border-b border-white/[0.07] bg-navy-900/80 backdrop-blur-xl backdrop-saturate-150"
          : "border-b border-transparent",
      )}
    >
      <div className="mx-auto flex h-16 w-full max-w-[1240px] items-center justify-between gap-2 px-4 sm:gap-6 sm:px-6 lg:h-[72px] lg:px-8">
        <Link href="/" aria-label="FlexicaAI home" className="shrink-0 rounded-md">
          <Image src="/logo-dark.svg" alt="FlexicaAI" width={148} height={37} priority className="h-6 w-auto min-[380px]:h-7 min-[400px]:h-8 lg:h-9" />
        </Link>

        <nav aria-label="Main" className="hidden lg:block">
          <ul className="flex items-center gap-1">
            {MAIN_NAV.map((n) => (
              <li key={n.href}>
                <Link
                  href={n.href}
                  aria-current={isActive(n.href) ? "page" : undefined}
                  className={cx(
                    "rounded-full px-3.5 py-2 text-[0.9rem] font-medium transition-colors",
                    isActive(n.href) ? "text-white" : "text-slate-300 hover:text-white",
                  )}
                >
                  {n.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>

        <div className="flex items-center gap-1 sm:gap-2">
          {/* Book a demo opens a WhatsApp chat (new tab), prefilled with a demo request.
              The one call to action is the solid button; Log in is a quiet text link after it,
              so the two never compete. Clinic staff still reach the app in one click, at every width. */}
          {/* Phone: one line — logo, this pill, Log in, the menu. Both stay on one line each
              (owner, 2026-12-04: they used to wrap into two-line blobs), and Log in stays
              in the top bar on every width (owner, same day). */}
          <ButtonLink href={WHATSAPP_URL} className="min-h-10 shrink-0 whitespace-nowrap px-3 py-2 text-[0.8rem] min-[380px]:px-3.5 min-[380px]:text-[0.82rem] sm:px-5 sm:text-[0.88rem]">
            <span className="max-[349px]:hidden">Book a demo</span>
            {/* The smallest phones (320 px) fit Log in and the menu only with a short label. */}
            <span className="min-[350px]:hidden">Demo</span>
          </ButtonLink>
          <Link
            href={LOGIN_PATH}
            className="inline-flex min-h-10 items-center whitespace-nowrap shrink-0 rounded-full px-2 py-2 text-[0.85rem] min-[380px]:px-2.5 min-[380px]:text-[0.9rem] sm:px-3.5 font-medium text-slate-300 transition-colors hover:text-white"
          >
            Log in
          </Link>
          <button
            ref={menuButton}
            type="button"
            className="grid size-10 shrink-0 place-items-center rounded-full text-white min-[380px]:size-11 lg:hidden"
            aria-expanded={open}
            aria-controls="mobile-menu"
            aria-label={open ? "Close menu" : "Open menu"}
            onClick={() => setOpen((v) => !v)}
          >
            {open ? <X className="size-5" aria-hidden /> : <Menu className="size-5" aria-hidden />}
          </button>
        </div>
      </div>

      {open && (
        <div id="mobile-menu" className="flex h-[calc(100dvh-4rem)] flex-col border-t border-white/[0.07] bg-navy-900 lg:hidden">
          <div className="flex-1 overflow-y-auto overscroll-contain px-4 pb-6 pt-5 sm:px-6">
          <nav aria-label="Mobile">
            <p className="eyebrow text-slate-500">Features</p>
            <ul className="mt-3 grid grid-cols-[minmax(0,1fr)] gap-1">
              {FEATURE_LINKS.map((f) => {
                const I = FEATURE_ICON[f.slug];
                return (
                  <li key={f.slug}>
                    <Link href={featurePath(f.slug)} className="flex items-center gap-3.5 rounded-xl px-2 py-2.5 hover:bg-white/5">
                      <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-white/[0.07] text-teal-glow ring-1 ring-white/10" aria-hidden>
                        <I className="size-[18px]" />
                      </span>
                      <span className="min-w-0">
                        <span className="block text-[1.05rem] font-medium text-white">{f.name}</span>
                        <span className="block truncate text-[0.85rem] text-slate-400">{f.short}</span>
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
            <p className="eyebrow mt-8 text-slate-500">Company</p>
            <ul className="mt-3 flex flex-wrap gap-2">
              {[
                { href: "/features", label: "All features" },
                { href: "/about", label: "About" },
                { href: "/contact", label: "Contact" },
              ].map((l) => (
                <li key={l.href}>
                  <Link href={l.href} className="inline-flex min-h-11 items-center rounded-full border border-white/15 px-4 text-[0.95rem] font-medium text-white hover:bg-white/5">
                    {l.label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
          </div>
          {/* Pinned under the list, so both are in thumb reach however far it scrolls. */}
          <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)] gap-3 border-t border-white/[0.07] px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3 sm:px-6">
            <ButtonLink href={LOGIN_PATH} tone="ghost-dark">
              Log in
            </ButtonLink>
            <ButtonLink href={WHATSAPP_URL} arrow className="whitespace-nowrap">
              Book a demo
            </ButtonLink>
          </div>
        </div>
      )}
    </header>
  );
}
