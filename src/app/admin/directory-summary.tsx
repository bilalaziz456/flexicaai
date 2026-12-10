import { cn } from "@/core/lib/utils";

/**
 * The totals above a directory list (screen rules §6: totals sit ABOVE the list). Counted
 * over the whole filtered set, not the page shown.
 */
export function DirectorySummary({
  items,
}: {
  items: { label: string; value: number; tone?: "warn" }[];
}) {
  const fmt = new Intl.NumberFormat("en-PK");
  return (
    <dl className="grid grid-cols-2 gap-2 sm:grid-cols-3 desk:flex desk:flex-wrap desk:gap-3">
      {items.map((i) => (
        <div key={i.label} className="rounded-xl border border-border/70 bg-card px-3.5 py-2.5 desk:min-w-36">
          <dt className="text-xs font-medium text-muted-foreground">{i.label}</dt>
          <dd className={cn("text-lg font-semibold tabular-nums", i.tone === "warn" && i.value > 0 && "text-warning-text")}>
            {fmt.format(i.value)}
          </dd>
        </div>
      ))}
    </dl>
  );
}
