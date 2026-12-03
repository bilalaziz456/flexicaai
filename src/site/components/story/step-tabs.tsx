import { cx } from "../ui";

/**
 * Phones and tablets: which step of a scroll story this is, and a way to jump to the
 * others. On a computer the pinned stage shows progress itself, so this is hidden there.
 * Plain anchor links (no script), so it works before hydration and with 3D off.
 */
export function StepTabs({ steps, current }: { steps: { id: string; label: string }[]; current: number }) {
  return (
    <nav aria-label="Steps" className="no-scrollbar -mx-4 mb-5 flex gap-2 overflow-x-auto px-4 lg:hidden">
      {steps.map((s, i) => (
        <a
          key={s.id}
          href={`#${s.id}`}
          aria-current={i === current ? "step" : undefined}
          className={cx(
            "inline-flex min-h-9 shrink-0 items-center rounded-full px-3.5 text-[0.82rem] font-medium transition-colors",
            i === current ? "bg-navy-800 text-white" : "bg-mist-200 text-ink-soft hover:bg-mist-300",
          )}
        >
          {s.label}
        </a>
      ))}
    </nav>
  );
}
