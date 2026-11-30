import type { ToothStatus } from "@/modules/dental/db/schema";

/**
 * A small drawing of the tooth in each odontogram cell (owner, 2026-11-25: "just has
 * numbers — can it have the teeth image and number?"). Drawn here as SVG, not an image
 * file: it takes the cell's own colour (`currentColor`), so every status keeps its
 * colour on screen and the drawing survives a black-and-white or thermal print.
 *
 * The SHAPE comes from the FDI number's last digit — 1-2 incisor, 3 canine, 4-5
 * premolar, 6-8 molar; in the primary set 4-5 are molars. Upper teeth are drawn roots
 * UP and lower teeth roots DOWN, so the crowns face each other across the bite line
 * the way a paper chart shows them.
 */

type Kind = "incisor" | "canine" | "premolar" | "molar";

export function toothKind(n: string): Kind {
  const quadrant = Number(n[0]);
  const pos = Number(n[1]);
  const primary = quadrant >= 5;
  if (pos <= 2) return "incisor";
  if (pos === 3) return "canine";
  if (primary) return "molar";
  return pos <= 5 ? "premolar" : "molar";
}

/** Quadrants 1, 2 (permanent) and 5, 6 (primary) are the upper jaw. */
export function isUpperTooth(n: string): boolean {
  return ["1", "2", "5", "6"].includes(n[0]);
}

// Each shape in a 20 × 32 box, crown at the top (y 0-13), roots below.
const SHAPES: Record<Kind, { crown: string; root: string; canal: string }> = {
  incisor: {
    crown: "M6 2 Q10 0.6 14 2 L14.6 12 Q10 14 5.4 12 Z",
    root: "M6.4 12.6 Q7 22 9.4 30 Q10 30.8 10.6 30 Q13 22 13.6 12.6 Z",
    canal: "M10 14 L10 28",
  },
  canine: {
    crown: "M5.5 4 L10 0.8 L14.5 4 L14 12 Q10 14 6 12 Z",
    root: "M6.5 12.6 Q7.5 24 10 31.2 Q12.5 24 13.5 12.6 Z",
    canal: "M10 14 L10 29",
  },
  premolar: {
    crown: "M4.5 3.2 Q6 0.8 8 2.6 Q10 1.8 12 2.6 Q14 0.8 15.5 3.2 L15 12 Q10 14 5 12 Z",
    root: "M6 12.6 Q6.4 22 8.8 29.4 L10 21 L11.2 29.4 Q13.6 22 14 12.6 Z",
    canal: "M9 14 L8.9 26 M11 14 L11.1 26",
  },
  molar: {
    crown: "M2.6 3.6 Q4 1 6.5 2.6 Q8.2 1.2 10 2.6 Q11.8 1.2 13.5 2.6 Q16 1 17.4 3.6 L17 12 Q10 14 3 12 Z",
    root: "M4 12.6 Q3.4 22 5.6 28.6 Q7.4 22 9 15 L11 15 Q12.6 22 14.4 28.6 Q16.6 22 16 12.6 Z",
    canal: "M6 14.5 L5.8 25 M14 14.5 L14.2 25",
  },
};

// What the status changes about the CROWN — work on it, or damage to it.
const CROWN_FILLED: ReadonlySet<ToothStatus> = new Set([
  "caries", "filled", "crown", "veneer", "sealant", "fractured", "bridge_abutment", "bridge_pontic",
]);
// No tooth there: drawn faint and dashed, so it reads as absent on paper too.
const ABSENT: ReadonlySet<ToothStatus> = new Set(["missing", "exfoliated", "unerupted", "bridge_pontic"]);

export function ToothGlyph({ n, status, endo }: { n: string; status?: ToothStatus; endo?: boolean }) {
  const s = SHAPES[toothKind(n)];
  const absent = status ? ABSENT.has(status) : false;
  const crownFill = status && CROWN_FILLED.has(status) ? 0.45 : 0.08;
  // An implant is a post, not a root: its root is drawn as a dashed outline.
  const implant = status === "implant";
  return (
    <svg
      viewBox="0 0 20 32"
      className="h-9 w-[22px]"
      aria-hidden="true"
      style={{ transform: isUpperTooth(n) ? "scaleY(-1)" : undefined, opacity: absent ? 0.4 : 1 }}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.1}
      strokeLinejoin="round"
    >
      {/* A pontic replaces a missing tooth: crown only, no root. */}
      {status === "bridge_pontic" ? null : (
        <path
          d={s.root}
          fill="currentColor"
          fillOpacity={0.05}
          strokeDasharray={absent || implant ? "2 1.6" : undefined}
        />
      )}
      <path d={s.crown} fill="currentColor" fillOpacity={crownFill} strokeDasharray={absent && status !== "bridge_pontic" ? "2 1.6" : undefined} />
      {/* Root canal: the canals drawn in, the way it is marked by hand. */}
      {endo || status === "root_canal" ? <path d={s.canal} strokeWidth={1.6} className="text-violet-600 dark:text-violet-400" stroke="currentColor" /> : null}
    </svg>
  );
}

/** A molar, as the icon of the "pick teeth on the chart" button (2026-11-30). */
export function ToothIcon({ className }: { className?: string }) {
  const s = SHAPES.molar;
  return (
    <svg viewBox="0 0 20 32" className={className} aria-hidden="true" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinejoin="round">
      <path d={s.root} />
      <path d={s.crown} />
    </svg>
  );
}
