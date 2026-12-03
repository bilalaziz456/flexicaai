"use client";

import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { WHATSAPP_URL } from "../../lib/contact";
import { ButtonLink, cx } from "../ui";

/**
 * Phones only: a slim "Book a demo on WhatsApp" bar along the bottom once the first
 * screen has scrolled away (owner, 2026-12-04). The header's pill is small and at the
 * top; this one sits where the thumb is.
 *
 * It steps aside wherever the page already offers the same buttons — any element marked
 * `data-demo-zone` (the book-a-demo section, the footer) — and on /contact, which is that
 * section as a page.
 */
export function DemoBar() {
  const pathname = usePathname();
  const [past, setPast] = useState(false);
  const [inZone, setInZone] = useState(false);

  useEffect(() => {
    const onScroll = () => setPast(window.scrollY > window.innerHeight * 0.8);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    const seen = new Set<Element>();
    const io = new IntersectionObserver((entries) => {
      for (const e of entries) {
        if (e.isIntersecting) seen.add(e.target);
        else seen.delete(e.target);
      }
      setInZone(seen.size > 0);
    });
    document.querySelectorAll("[data-demo-zone]").forEach((el) => io.observe(el));
    return () => {
      window.removeEventListener("scroll", onScroll);
      io.disconnect();
    };
  }, [pathname]);

  if (pathname.startsWith("/contact")) return null;
  const shown = past && !inZone;

  return (
    <div
      aria-hidden={!shown}
      inert={!shown}
      className={cx(
        "fixed inset-x-0 bottom-0 z-40 flex items-center gap-2.5 border-t border-white/[0.08] bg-navy-900/90 px-4 pt-2.5 backdrop-blur-xl transition-transform duration-500 ease-[var(--ease-out-expo)] sm:hidden",
        "pb-[max(0.625rem,env(safe-area-inset-bottom))]",
        shown ? "translate-y-0" : "translate-y-full",
      )}
    >
      <ButtonLink href={WHATSAPP_URL} className="flex-1 py-2.5" arrow>
        Book a demo on WhatsApp
      </ButtonLink>
    </div>
  );
}
