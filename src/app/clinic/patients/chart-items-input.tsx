"use client";

import { useState } from "react";
import { LayoutGrid } from "lucide-react";
import { clinicalUiFor } from "@/config/clinical-record-ui";
import { Button } from "@/core/ui/button";
import { Dialog } from "@/core/ui/dialog";
import { Input } from "@/core/ui/input";
import { cn } from "@/core/lib/utils";

/** A typed list ("47, 48, 53") as its items, in order, each once. */
function splitItems(list: string): string[] {
  return [...new Set(list.split(/[\s,;/]+/).map((s) => s.trim()).filter(Boolean))];
}

/**
 * The treatment plan's "Teeth" box with a chart button inside it (owner, 2026-11-30):
 * the button opens the specialty's chart — the odontogram, for dental — where several
 * teeth are picked at once, and the box then shows their numbers. Typing still works.
 *
 * Specialty-agnostic: the chart and its icon come from the clinic's module through
 * `clinicalUiFor`, the same way the patient's chart card gets them. A clinic whose
 * module has no chart gets the plain box. The chart shown is the patient's own (so the
 * teeth carry their current state) when the viewer may see it, else an empty one.
 */
export function ChartItemsInput({
  value,
  onChange,
  modulesEnabled,
  chart,
  placeholder,
  className,
  ariaLabel,
}: {
  value: string;
  onChange: (next: string) => void;
  modulesEnabled: readonly string[];
  chart: unknown;
  placeholder?: string;
  className?: string;
  ariaLabel?: string;
}) {
  const ui = clinicalUiFor(modulesEnabled);
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);

  if (!ui) {
    return (
      <Input value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} aria-label={ariaLabel} maxLength={150} className={className} />
    );
  }
  const { PatientChart, ItemIcon } = ui;
  const toggle = (key: string) => setPicked((p) => (p.includes(key) ? p.filter((k) => k !== key) : [...p, key]));

  return (
    <>
      <div className={cn("relative", className)}>
        <Input
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          aria-label={ariaLabel}
          maxLength={150}
          className="h-full w-full pr-8"
        />
        <button
          type="button"
          onClick={() => {
            // Opens on what the box already says, so the chart adds to it.
            setPicked(splitItems(value));
            setOpen(true);
          }}
          title="Pick on the chart"
          aria-label="Pick on the chart"
          className="absolute inset-y-0 right-0 flex w-8 items-center justify-center rounded-r-md text-muted-foreground hover:text-primary"
        >
          {ItemIcon ? <ItemIcon className="h-4 w-3" /> : <LayoutGrid className="size-3.5" aria-hidden="true" />}
        </button>
      </div>
      {open ? (
        <Dialog
          open
          onOpenChange={(o) => (o ? null : setOpen(false))}
          size="lg"
          title="Pick on the chart"
          description={picked.length ? `Selected: ${picked.join(", ")}` : "Click each one to select it; click again to remove it."}
          footer={
            <>
              <Button type="button" variant="ghost" onClick={() => setPicked([])} disabled={picked.length === 0} className="mr-auto">
                Clear
              </Button>
              <Button type="button" variant="outline" onClick={() => setOpen(false)}>
                Cancel
              </Button>
              <Button
                type="button"
                onClick={() => {
                  onChange(picked.join(", "));
                  setOpen(false);
                }}
              >
                {picked.length ? `Use selected (${picked.length})` : "Use none"}
              </Button>
            </>
          }
        >
          <PatientChart chart={chart ?? {}} onSelectItem={toggle} selectedItems={picked} />
        </Dialog>
      ) : null}
    </>
  );
}
