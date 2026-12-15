"use client";

import Link from "next/link";
import { ChevronRight, LogOut, Menu, Settings } from "lucide-react";
import { signOut } from "@/core/auth/actions";
import { Dialog } from "@/core/ui/dialog";
import { cn } from "@/core/lib/utils";
import { isNavGroup, type NavItem, type NavNode } from "@/core/ui/panel-nav";

/**
 * Navigation on a phone or tablet (owner, 2026-12-03; docs/responsive-ui-rules.md §3).
 * The same five places in both, so nothing moves when a tablet is turned or a person
 * switches device — and the same in the browser and the future app:
 *
 *  - Phone: a **bottom tab bar** — the four places this person uses most, then More.
 *  - Tablet: a **rail** down the left with the same five, labelled.
 *  - More: a sheet with every other page the person may open, in the sidebar's
 *    groups, then Settings and Sign out — nothing hidden in a drawer.
 *
 * Which four is the panel's call (`bottomTabs`, by role); `pickTabs` keeps only the
 * ones this person can see and fills any gap from the top-level nav, so a tab is never
 * a page they would be refused.
 */

export const TAB_COUNT = 4;

/** The tab bar's four, from the panel's preference order then the top-level items. */
export function pickTabs(nodes: NavNode[], preferred: readonly string[] | undefined): NavItem[] {
  const flat = nodes.flatMap((n) => (isNavGroup(n) ? n.items : [n]));
  const out: NavItem[] = [];
  const add = (i: NavItem | undefined) => {
    if (i && out.length < TAB_COUNT && !out.some((o) => o.href === i.href)) out.push(i);
  };
  for (const href of preferred ?? []) add(flat.find((i) => i.href === href));
  for (const n of nodes) if (!isNavGroup(n)) add(n);
  return out;
}

const tabLabel = (i: NavItem) => i.short ?? i.label;

export function BottomTabBar({
  tabs,
  activeHref,
  onMore,
  moreOpen,
}: {
  tabs: NavItem[];
  /** The tab holding the current page, or null when it lives under More. */
  activeHref: string | null;
  onMore: () => void;
  moreOpen: boolean;
}) {
  return (
    <nav
      aria-label="Main"
      data-bottom-bar=""
      className="fixed inset-x-0 bottom-0 z-40 hidden border-t border-border/70 bg-card/95 pb-[env(safe-area-inset-bottom,0px)] backdrop-blur-xl touch:max-md:block print:hidden"
    >
      <ul className="grid h-16 grid-cols-5">
        {tabs.map((t) => (
          <li key={t.href} className="min-w-0">
            <TabLink item={t} active={activeHref === t.href} />
          </li>
        ))}
        <li className="min-w-0">
          <button
            type="button"
            onClick={onMore}
            aria-expanded={moreOpen}
            className={tabCls(activeHref === null || moreOpen)}
          >
            <span className={pillCls(activeHref === null || moreOpen)}>
              <Menu className="size-[1.375rem]" aria-hidden="true" />
            </span>
            <span className="max-w-full truncate px-0.5">More</span>
          </button>
        </li>
      </ul>
    </nav>
  );
}

function TabLink({ item, active }: { item: NavItem; active: boolean }) {
  const Icon = item.Icon;
  return (
    <Link href={item.href} aria-current={active ? "page" : undefined} className={tabCls(active)}>
      <span className={pillCls(active)}>
        <Icon className="size-[1.375rem]" aria-hidden="true" />
      </span>
      <span className="max-w-full truncate tracking-[-0.01em]">{tabLabel(item)}</span>
    </Link>
  );
}

const tabCls = (active: boolean) =>
  cn(
    "flex h-full w-full flex-col items-center justify-center gap-0.5 px-0.5 text-[0.65625rem] font-semibold outline-none select-none focus-visible:ring-2 focus-visible:ring-ring/60 focus-visible:ring-inset",
    active ? "text-primary-text" : "text-muted-foreground",
  );
// The active place gets a soft pill behind its icon (Material 3), the same on iPhone.
const pillCls = (active: boolean) =>
  cn(
    "grid h-8 w-14 place-items-center rounded-full transition-colors duration-200",
    active ? "bg-primary/15" : "",
  );

export function NavRail({
  tabs,
  activeHref,
  onMore,
  moreOpen,
  brand,
  logo,
}: {
  tabs: NavItem[];
  activeHref: string | null;
  onMore: () => void;
  moreOpen: boolean;
  brand: string;
  logo: React.ReactNode;
}) {
  return (
    <nav
      aria-label="Main"
      className="fixed inset-y-0 left-0 z-30 hidden w-[5.5rem] flex-col items-center gap-1 border-r border-sidebar-border bg-sidebar pt-[max(1rem,env(safe-area-inset-top,0px))] pb-[max(1rem,env(safe-area-inset-bottom,0px))] touch:md:flex print:hidden"
    >
      <Link href={brand} aria-label="Home" className="mb-3 rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-ring/60">
        {logo}
      </Link>
      {tabs.map((t) => {
        const Icon = t.Icon;
        const active = activeHref === t.href;
        return (
          <Link key={t.href} href={t.href} aria-current={active ? "page" : undefined} className={railCls(active)}>
            <span className={pillCls(active)}>
              <Icon className="size-[1.375rem]" aria-hidden="true" />
            </span>
            <span className="w-full truncate px-0.5 text-center">{tabLabel(t)}</span>
          </Link>
        );
      })}
      <button type="button" onClick={onMore} aria-expanded={moreOpen} className={railCls(activeHref === null || moreOpen)}>
        <span className={pillCls(activeHref === null || moreOpen)}>
          <Menu className="size-[1.375rem]" aria-hidden="true" />
        </span>
        <span>More</span>
      </button>
    </nav>
  );
}

const railCls = (active: boolean) =>
  cn(
    "flex w-[5.25rem] flex-col items-center gap-1 rounded-xl py-1.5 text-[0.6875rem] font-semibold tracking-[-0.01em] outline-none focus-visible:ring-2 focus-visible:ring-ring/60",
    active ? "text-primary-text" : "text-muted-foreground",
  );

/** Everything that is not a tab: the sidebar's pages in its groups, then the person. */
export function MoreSheet({
  open,
  onOpenChange,
  nodes,
  tabs,
  isActive,
  accountHref,
  showSettings,
  userName,
  identityLabel,
  avatar,
}: {
  open: boolean;
  onOpenChange: (next: boolean) => void;
  nodes: NavNode[];
  tabs: NavItem[];
  isActive: (i: NavItem) => boolean;
  accountHref: string;
  /** False when the person may not open the settings page (the shell decides). */
  showSettings: boolean;
  userName: string;
  identityLabel: string;
  avatar: React.ReactNode;
}) {
  const inTabs = (i: NavItem) => tabs.some((t) => t.href === i.href);
  // Settings is its own labelled row at the bottom (Screens artifact, "More, as a
  // sheet"; owner, 2026-12-16) rather than a tile, so it is taken out of the grid.
  const loose = nodes.filter((n): n is NavItem => !isNavGroup(n) && !inTabs(n) && n.href !== accountHref);
  const groups = nodes
    .filter(isNavGroup)
    .map((g) => ({ ...g, items: g.items.filter((i) => !inTabs(i) && i.href !== accountHref) }))
    .filter((g) => g.items.length > 0);
  const close = () => onOpenChange(false);

  return (
    <Dialog open={open} onOpenChange={onOpenChange} title="More" description={identityLabel} size="lg">
      <div className="flex flex-col gap-5 pb-1">
        {loose.length ? <Grid items={loose} isActive={isActive} onPick={close} /> : null}
        {groups.map((g) => (
          <section key={g.group} className="flex flex-col gap-2">
            <h3 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">{g.group}</h3>
            <Grid items={g.items} isActive={isActive} onPick={close} />
          </section>
        ))}
        <div className="flex flex-col divide-y divide-border/70 rounded-2xl border border-border/70 well">
          {showSettings ? (
            <Link
              href={accountHref}
              onClick={close}
              aria-current={isActive({ href: accountHref, label: "Settings", Icon: Settings }) ? "page" : undefined}
              className="flex min-h-14 items-center gap-3 px-4 text-[0.9375rem] font-semibold outline-none focus-visible:ring-2 focus-visible:ring-ring/60"
            >
              <Settings className="size-5 text-primary-text" aria-hidden="true" />
              <span className="flex-1">Settings</span>
              <span className="flex min-w-0 items-center gap-2 text-sm font-normal text-muted-foreground">
                {avatar}
                <span className="max-w-[9rem] truncate">{userName}</span>
              </span>
              <ChevronRight className="size-5 text-muted-foreground" aria-hidden="true" />
            </Link>
          ) : null}
          <form action={signOut}>
            <button type="submit" className="flex min-h-14 w-full items-center gap-3 px-4 text-left text-[0.9375rem] font-semibold text-destructive-text outline-none focus-visible:ring-2 focus-visible:ring-ring/60">
              <LogOut className="size-5" aria-hidden="true" />
              Sign out
            </button>
          </form>
        </div>
      </div>
    </Dialog>
  );
}

function Grid({ items, isActive, onPick }: { items: NavItem[]; isActive: (i: NavItem) => boolean; onPick: () => void }) {
  return (
    <ul className="grid grid-cols-4 gap-2 sm:grid-cols-5">
      {items.map((i) => {
        const Icon = i.Icon;
        const active = isActive(i);
        return (
          <li key={i.href + i.label}>
            <Link
              href={i.href}
              onClick={onPick}
              aria-current={active ? "page" : undefined}
              className={cn(
                "flex min-h-[4.75rem] flex-col items-center justify-center gap-1.5 rounded-2xl px-1 py-2 text-center text-xs leading-tight font-semibold outline-none focus-visible:ring-2 focus-visible:ring-ring/60",
                active ? "bg-primary/15 text-primary-text" : "bg-foreground/[0.04] text-foreground",
              )}
            >
              <Icon className={cn("size-[1.375rem]", active ? "" : "text-primary-text")} aria-hidden="true" />
              <span className="line-clamp-2">{i.label}</span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

