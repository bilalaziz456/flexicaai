"use client";

import { useState, useSyncExternalStore } from "react";
import { Loader2, Share2 } from "lucide-react";
import { Button } from "@/core/ui/button";
import { toast } from "@/core/ui/toast";
import { useIsDesk } from "@/core/ui/layout-mode";
import { cn } from "@/core/lib/utils";
import { pdfFailureReason } from "@/core/ui/download-pdf";

/**
 * "Share" beside every Download on a phone or tablet (docs/responsive-ui-rules.md §8):
 * the phone's own share sheet with the PDF attached — WhatsApp, Gmail, Files, AirDrop,
 * a printer app. On a computer it is not shown, and nor where the browser cannot share
 * files (then Download is the way).
 *
 * Making the PDF takes seconds, and a browser lets a page open the share sheet only
 * straight after a tap (iPhone strictly). So the first tap makes the file and tries to
 * share at once; if the browser says the tap has expired, the button turns into
 * "Share PDF" and the next tap shares the file already made.
 */

const noop = () => () => {};
function canShareFiles(): boolean {
  try {
    const probe = new File([new Uint8Array(1)], "x.pdf", { type: "application/pdf" });
    return typeof navigator.share === "function" && Boolean(navigator.canShare?.({ files: [probe] }));
  } catch {
    return false;
  }
}

export function useCanSharePdf(): boolean {
  const isDesk = useIsDesk();
  const supported = useSyncExternalStore(noop, canShareFiles, () => false);
  return supported && !isDesk;
}

type Made = { bytes: Uint8Array; name: string };

export function SharePdfButton({
  make,
  variant = "link",
  className,
}: {
  /** Makes the PDF (the same file Download would save). */
  make: () => Promise<Made>;
  /** `link` beside a Download link; `button` beside a Download PDF button. */
  variant?: "link" | "button";
  className?: string;
}) {
  const can = useCanSharePdf();
  const [busy, setBusy] = useState(false);
  const [ready, setReady] = useState<File | null>(null);
  if (!can) return null;

  const share = async (file: File): Promise<boolean> => {
    try {
      await navigator.share({ files: [file], title: file.name });
      return true;
    } catch (e) {
      // The person closed the sheet: nothing went wrong.
      if (e instanceof DOMException && e.name === "AbortError") return true;
      // The tap that started this has expired while the PDF was made.
      if (e instanceof DOMException && e.name === "NotAllowedError") return false;
      toast.error("Couldn't open the share sheet. Use Download instead.");
      return true;
    }
  };

  const run = async () => {
    if (busy) return;
    if (ready) {
      const file = ready;
      setReady(null);
      await share(file);
      return;
    }
    setBusy(true);
    try {
      const { bytes, name } = await make();
      const file = new File([bytes as BlobPart], name, { type: "application/pdf" });
      if (!(await share(file))) setReady(file);
    } catch (e) {
      toast.error(`Couldn't make the PDF (${pdfFailureReason(e)}).`);
    } finally {
      setBusy(false);
    }
  };

  const icon = busy ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <Share2 className="size-4" aria-hidden="true" />;
  const label = busy ? "Preparing…" : ready ? "Share PDF" : "Share";

  if (variant === "button") {
    return (
      <Button type="button" size="sm" variant={ready ? "default" : "outline"} onClick={run} disabled={busy} data-no-pdf="" className={className}>
        {icon}
        {label}
      </Button>
    );
  }
  return (
    <button
      type="button"
      onClick={run}
      disabled={busy}
      data-no-pdf=""
      className={cn(
        "inline-flex items-center gap-1.5 whitespace-nowrap text-sm font-medium underline-offset-4 hover:underline disabled:opacity-60",
        ready && "text-primary-text",
        className,
      )}
    >
      {icon}
      {label}
    </button>
  );
}
