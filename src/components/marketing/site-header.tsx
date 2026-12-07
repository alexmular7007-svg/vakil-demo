"use client";

import Link from "next/link";
import { Menu as MenuIcon } from "lucide-react";
import { Logo } from "@/components/brand";
import { Button } from "@/components/ui/button";
import { Sheet, SheetClose, closeSheet } from "@/components/ui/overlay";
import { ThemeSwitch } from "./theme-switch";

const links = [
  { href: "/#features", label: "Features" },
  { href: "/templates", label: "Templates" },
  { href: "/tools/ipc-to-bns", label: "IPC → BNS" },
  { href: "/pricing", label: "Pricing" },
  { href: "/advocates", label: "Advocates" },
];

const MENU_ID = "site-menu";

export function SiteHeader() {
  return (
    <header className="glass sticky top-0 z-40 rounded-none border-x-0 border-t-0 shadow-none">
      <div className="mx-auto flex h-16 max-w-6xl items-center gap-6 px-4 sm:px-6">
        <Logo />
        <nav aria-label="Main" className="hidden items-center gap-1 lg:flex">
          {links.map((l) => (
            <Link key={l.href} href={l.href} className="rounded-md px-3 py-2 text-sm font-medium whitespace-nowrap text-ink-2 hover:bg-surface-2 hover:text-ink">
              {l.label}
            </Link>
          ))}
        </nav>
        {/* Theme switch sits with the account actions on every breakpoint; the menu
            button joins it below `lg`, so the bar keeps its original spacing. */}
        <div className="ml-auto flex items-center gap-1.5 sm:gap-2">
          <ThemeSwitch />
          <div className="hidden items-center gap-2 sm:flex">
            <Button asChild variant="ghost" size="sm">
              <Link href="/login">Sign in</Link>
            </Button>
            <Button asChild size="sm">
              <Link href="/signup">Start free</Link>
            </Button>
          </div>
          {/* popoverTarget opens the menu natively: no JavaScript or hydration needed. */}
          <button
            type="button"
            popoverTarget={MENU_ID}
            className="inline-flex size-11 cursor-pointer items-center justify-center rounded-md text-ink-2 hover:bg-surface-2 active:bg-surface-2 max-sm:-mr-1.5 lg:hidden"
            aria-label="Open menu"
          >
            <MenuIcon className="size-6" />
          </button>
        </div>
      </div>
      <Sheet id={MENU_ID} side="right" label="Menu">
        <div className="flex h-16 shrink-0 items-center justify-between border-b border-border pr-2 pl-4">
          <Logo />
          <SheetClose sheetId={MENU_ID} label="Close menu" />
        </div>
        <nav aria-label="Mobile" className="grid min-h-0 flex-1 content-start gap-1 overflow-y-auto overscroll-contain p-3">
          {links.map((l) => (
            <Link
              key={l.href}
              href={l.href}
              onClick={closeSheet}
              className="rounded-md px-3 py-3 text-base font-semibold text-ink hover:bg-surface-2 active:bg-surface-2"
            >
              {l.label}
            </Link>
          ))}
        </nav>
        <div className="grid shrink-0 gap-2 border-t border-border p-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
          <Button asChild variant="outline">
            <Link href="/login" onClick={closeSheet}>
              Sign in
            </Link>
          </Button>
          <Button asChild>
            <Link href="/signup" onClick={closeSheet}>
              Start free
            </Link>
          </Button>
        </div>
      </Sheet>
    </header>
  );
}
