"use client";

import { useBackCloses } from "@/core/ui/back-closes";
import { Dialog as DialogPrimitive } from "@base-ui/react/dialog";
import { Drawer } from "@base-ui/react/drawer";
import { X } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/core/lib/utils";
import { useIsDesk } from "@/core/ui/layout-mode";

/**
 * The modal shell — backdrop, positioning, entrance, header and footer, once.
 *
 * Five files had hand-copied the same three class strings (`fixed inset-0 z-[100]
 * bg-black/50 …` plus a centred popup plus the `data-[starting-style]` pair), so a
 * modal's corner radius or its animation was five edits, and in practice they had
 * already drifted. Everything here is presentation: `DialogPrimitive` still does the
 * focus trap, the Escape handling and the scroll lock, and callers keep passing their
 * own `open` / `onOpenChange`.
 *
 * `size` exists because the two real cases are genuinely different — a confirmation
 * is a sentence and a button, a form is a column of fields — and letting each caller
 * pick its own `max-w-…` is how five copies started.
 */
const sizes = {
  sm: "max-w-sm",
  md: "max-w-lg",
  lg: "max-w-2xl",
  // A document or image viewer — the content is the point, so it takes the room.
  xl: "max-w-5xl",
} as const;

export function Dialog({
  open,
  onOpenChange,
  title,
  description,
  size = "sm",
  footer,
  /** Hides the corner close button — for a dialog that must be answered, not dismissed. */
  dismissible = true,
  className,
  children,
}: {
  open: boolean;
  onOpenChange: (next: boolean) => void;
  title: ReactNode;
  description?: ReactNode;
  size?: keyof typeof sizes;
  footer?: ReactNode;
  dismissible?: boolean;
  className?: string;
  children?: ReactNode;
}) {
  // Phone and tablet: the same content as a bottom sheet (docs/responsive-ui-rules.md
  // §5) — no caller changes. Chosen per render from the layout, not per caller, so
  // every one of the ~40 dialogs follows the rule at once.
  const isDesk = useIsDesk();
  if (!isDesk) {
    return (
      <BottomSheet
        open={open}
        onOpenChange={onOpenChange}
        title={title}
        description={description}
        footer={footer}
        dismissible={dismissible}
        full={size === "xl"}
        className={className}
      >
        {children}
      </BottomSheet>
    );
  }
  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        {/* Blurred rather than a flat 50% black. Over the tinted ground a plain scrim
            reads as a grey sheet; diffusing what is behind it says "the page is still
            there, you are just not in it", which is what a modal means. */}
        <DialogPrimitive.Backdrop className="fixed inset-0 z-[100] bg-[hsl(var(--shadow-color)/0.45)] backdrop-blur-[3px] transition-opacity duration-200 data-[ending-style]:opacity-0 data-[starting-style]:opacity-0" />
        <DialogPrimitive.Popup
          // Publishes the surface a nested `.well` inside the dialog should take
          // (globals.css). A dialog is an elevated plane, so boxes inside it recede.
          data-slot="dialog-popup"
          className={cn(
            "fixed top-1/2 left-1/2 z-[100] flex max-h-[90vh] w-[calc(100%-2rem)] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-2xl border border-border/70 bg-elevated text-card-foreground elev-4 outline-none",
            // Rises very slightly as it arrives rather than only scaling — a scale-only
            // entrance reads as a zoom, a lift reads as something being brought forward.
            "transition-[opacity,transform] duration-200 ease-out data-[ending-style]:translate-y-[calc(-50%+4px)] data-[ending-style]:scale-[0.98] data-[ending-style]:opacity-0 data-[starting-style]:translate-y-[calc(-50%+8px)] data-[starting-style]:scale-[0.98] data-[starting-style]:opacity-0",
            sizes[size],
            className,
          )}
        >
          <div className="flex items-start justify-between gap-4 px-5 pt-5 pb-3">
            <div className="min-w-0">
              <DialogPrimitive.Title className="font-display text-base font-semibold tracking-[-0.015em] break-words">
                {title}
              </DialogPrimitive.Title>
              {description ? (
                <DialogPrimitive.Description className="mt-1 text-sm break-words text-muted-foreground">
                  {description}
                </DialogPrimitive.Description>
              ) : null}
            </div>
            {dismissible ? (
              <DialogPrimitive.Close
                aria-label="Close"
                className="-mt-1 -mr-1 shrink-0 rounded-lg p-1.5 text-muted-foreground transition-colors outline-none hover:bg-foreground/[0.06] hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/60"
              >
                <X className="size-4" aria-hidden="true" />
              </DialogPrimitive.Close>
            ) : null}
          </div>

          {/* The body scrolls, the header and footer do not: on a phone a long form
              otherwise pushes its own submit button off the bottom of the screen. */}
          {children ? (
            <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-5 text-sm">{children}</div>
          ) : null}

          {footer ? (
            <div className="flex flex-wrap items-center justify-end gap-2 border-t border-border/70 bg-surface-sunken px-5 py-3.5">
              {footer}
            </div>
          ) : null}
        </DialogPrimitive.Popup>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

/**
 * The touch presentation of `Dialog`: a bottom sheet (Base UI Drawer) that rises from
 * the bottom edge, is dragged down or tapped outside to close, and keeps its header and
 * footer still while the body scrolls. Full width on a phone, at most 720 px and
 * centred on a tablet. A must-answer dialog (`dismissible={false}`) can be neither
 * swiped away nor closed by tapping outside — only by its own buttons.
 *
 * The footer pads by the safe area so its buttons clear the iPhone home bar and the
 * Android gesture bar. `VirtualKeyboardProvider` keeps a focused field above the
 * on-screen keyboard.
 */
function BottomSheet({
  open,
  onOpenChange,
  title,
  description,
  footer,
  dismissible,
  full,
  className,
  children,
}: {
  open: boolean;
  onOpenChange: (next: boolean) => void;
  title: ReactNode;
  description?: ReactNode;
  footer?: ReactNode;
  dismissible: boolean;
  /** A viewer (xl): the whole screen, because the content is the point. */
  full: boolean;
  className?: string;
  children?: ReactNode;
}) {
  // Back closes the sheet (back-closes.ts). Not a must-answer one: Back there would
  // leave it on screen with its history entry gone.
  const { markNavigating } = useBackCloses(open && dismissible, () => onOpenChange(false));
  return (
    <Drawer.Root
      open={open}
      onOpenChange={(next) => {
        // A must-answer sheet ignores swipes and outside taps; its buttons call
        // onOpenChange themselves.
        if (!next && !dismissible) return;
        onOpenChange(next);
      }}
      disablePointerDismissal={!dismissible}
    >
      <Drawer.VirtualKeyboardProvider>
        <Drawer.Portal>
          <Drawer.Backdrop className="fixed inset-0 z-[100] min-h-dvh bg-[hsl(var(--shadow-color)/0.5)] opacity-[calc(1-var(--drawer-swipe-progress,0))] transition-opacity duration-300 data-ending-style:opacity-0 data-starting-style:opacity-0 data-swiping:duration-0" />
          <Drawer.Viewport className="fixed inset-0 z-[100] flex items-end justify-center">
            <Drawer.Popup
              data-slot="dialog-popup"
              onClickCapture={(e) => {
                // A link followed from the sheet (More's pages, a patient name) is a page
                // change — Back must not be used to tidy history while it is in flight.
                const a = (e.target as Element).closest("a[href]");
                if (a && a.getAttribute("target") !== "_blank" && !a.hasAttribute("download")) markNavigating();
              }}
              className={cn(
                "flex w-full max-w-[720px] flex-col overflow-hidden rounded-t-[20px] border border-b-0 border-border/70 bg-elevated text-card-foreground shadow-[0_-12px_40px_hsl(var(--shadow-color)/0.25)] outline-none",
                full ? "h-[100dvh] max-h-[100dvh] rounded-t-none" : "max-h-[92dvh]",
                "[transform:translateY(var(--drawer-swipe-movement-y,0px))] transition-transform duration-300 ease-[cubic-bezier(0.32,0.72,0,1)] data-swiping:select-none data-ending-style:[transform:translateY(100%)] data-starting-style:[transform:translateY(100%)]",
                className,
              )}
            >
              {/* Grab handle + header: the part you drag. */}
              <div className="shrink-0 touch-none select-none">
                <div aria-hidden="true" className="mx-auto mt-2 h-1 w-9 rounded-full bg-border" />
                <div className="flex items-start justify-between gap-3 px-5 pt-3 pb-3">
                  <div className="min-w-0">
                    <Drawer.Title className="font-display text-lg font-semibold tracking-[-0.015em] break-words">
                      {title}
                    </Drawer.Title>
                    {description ? (
                      <Drawer.Description className="mt-1 text-sm break-words text-muted-foreground">
                        {description}
                      </Drawer.Description>
                    ) : null}
                  </div>
                  {dismissible ? (
                    <Drawer.Close
                      aria-label="Close"
                      className="-mt-1 -mr-1.5 grid size-10 shrink-0 place-items-center rounded-full bg-foreground/[0.06] text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring/60"
                    >
                      <X className="size-[1.125rem]" aria-hidden="true" />
                    </Drawer.Close>
                  ) : null}
                </div>
              </div>

              {children ? (
                <Drawer.Content className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-5 text-[0.9375rem]">
                  {children}
                </Drawer.Content>
              ) : null}

              {footer ? (
                // Full-width buttons a thumb can hit, primary last (bottom-right).
                <div className="flex shrink-0 flex-wrap items-center gap-2 border-t border-border/70 bg-surface-sunken px-5 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom,0px))] [&>*]:min-h-11 [&>button]:flex-1">
                  {footer}
                </div>
              ) : (
                <div aria-hidden="true" className="h-[env(safe-area-inset-bottom,0px)] shrink-0" />
              )}
            </Drawer.Popup>
          </Drawer.Viewport>
        </Drawer.Portal>
      </Drawer.VirtualKeyboardProvider>
    </Drawer.Root>
  );
}
