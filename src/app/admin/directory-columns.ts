import type { Column } from "@/core/ui/data-table";

/**
 * The shared DataTable draws its cells with NO horizontal padding, so on a wide list a
 * right-aligned figure ran straight into the next column ("Fee" against "Profile",
 * owner's report, 2026-12-11). The directory tables space every column instead of
 * changing the primitive, which other tables lay out around.
 */
export function spaced<T>(columns: Column<T>[]): Column<T>[] {
  return columns.map((c, i) => {
    const pad = i === columns.length - 1 ? "pl-4" : i === 0 ? "pr-4" : "px-4";
    return {
      ...c,
      headerClassName: [pad, c.headerClassName].filter(Boolean).join(" "),
      cellClassName: [pad, c.cellClassName].filter(Boolean).join(" "),
    };
  });
}
