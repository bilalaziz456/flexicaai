"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { MessageCircle } from "lucide-react";
import { Dialog } from "@/core/ui/dialog";
import { buttonVariants } from "@/core/ui/button";
import { WHATSAPP_ARRIVAL_PARAM } from "@/core/appointments/whatsapp-share";

/**
 * "Save & send WhatsApp" on a form whose save lands on ANOTHER page (owner, 2026-11-30):
 * the new appointment or invoice. The message can only be written once it is saved,
 * but a browser opens a new tab only straight from a click, so:
 *
 *   1. the button's click opens a placeholder tab (`openWhatsAppTab`), allowed because
 *      it is the click;
 *   2. the form saves, and the server redirects with `?wa=1`;
 *   3. the page it lands on renders `<WhatsAppOnArrival>`, which points that tab at
 *      the patient's chat.
 *
 * The tab is kept in this module, which outlives the redirect: a Server Action's
 * redirect is a client-side navigation, so the page is never reloaded. If the tab is
 * gone anyway (closed, blocked, a reload), the page asks with one button instead —
 * a click there is allowed to open it.
 */

let pending: Window | null = null;

/** Call in the button's click: opens the tab the chat will load in. */
export function openWhatsAppTab(): void {
  closeWhatsAppTab();
  const win = window.open("", "_blank");
  if (!win) return;
  // The chat page must not be able to reach back into the app's window.
  win.opener = null;
  try {
    win.document.title = "WhatsApp";
    win.document.body.style.font = "16px system-ui, sans-serif";
    win.document.body.style.padding = "2rem";
    win.document.body.textContent = "Opening WhatsApp…";
  } catch {
    // A placeholder that cannot be written to still works as the tab.
  }
  pending = win;
}

/** The save did not go through (an error, or a question first): close the tab again. */
export function closeWhatsAppTab(): void {
  if (pending && !pending.closed) pending.close();
  pending = null;
}

export function WhatsAppOnArrival({ url, flag }: { url: string | null; flag: string | null | undefined }) {
  const router = useRouter();
  const done = useRef(false);
  // The link is kept here, not read from props: removing `?wa=1` re-renders the page
  // without it, and the question must still have something to open.
  const [askUrl, setAskUrl] = useState<string | null>(null);
  useEffect(() => {
    // `done` guards React's development double-run: one tab, not two.
    if (done.current || flag !== "1") return;
    done.current = true;
    const u = new URL(window.location.href);
    u.searchParams.delete(WHATSAPP_ARRIVAL_PARAM);
    router.replace(u.pathname + u.search + u.hash, { scroll: false });
    if (!url) {
      closeWhatsAppTab();
      return;
    }
    const win = pending;
    pending = null;
    if (win && !win.closed) win.location.href = url;
    // An external store (a window), not React state, is what the effect syncs with;
    // the fallback question is the one piece of state it sets.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    else setAskUrl(url);
  }, [flag, url, router]);
  if (!askUrl) return null;
  return (
    <Dialog
      open
      onOpenChange={(o) => (o ? null : setAskUrl(null))}
      title="Saved — send it on WhatsApp?"
      description="Opens the patient's chat in your WhatsApp with the message typed in. Press Send there."
      footer={
        <a
          href={askUrl}
          target="_blank"
          rel="noopener noreferrer"
          onClick={() => setAskUrl(null)}
          className={buttonVariants({})}
        >
          <MessageCircle className="size-4" aria-hidden="true" /> Send on WhatsApp
        </a>
      }
    />
  );
}
