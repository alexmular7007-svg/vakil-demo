"use client";

import { Moon, Sun } from "lucide-react";
import { useTheme } from "next-themes";
import { useSyncExternalStore } from "react";
import { cn } from "@/lib/utils";

/**
 * Landing-page theme switch: one button, Sun for light and Moon for dark.
 *
 * It drives the same next-themes provider as the workspace (`src/components/providers.tsx`),
 * so a choice made here is the choice the dashboard shows, and vice versa. The icon is
 * only painted after hydration (`useMounted`): the server cannot know the visitor's theme,
 * so rendering it up front would flash the wrong glyph.
 */

const subscribe = () => () => {};
const useMounted = () => useSyncExternalStore(subscribe, () => true, () => false);

export function ThemeSwitch({ className }: { className?: string }) {
  const { resolvedTheme, setTheme } = useTheme();
  const mounted = useMounted();
  // `system` resolves to the visitor's OS preference; the switch then converts it
  // into an explicit choice, which is what gets persisted.
  const isDark = mounted && resolvedTheme === "dark";
  const action = isDark ? "Switch to light mode" : "Switch to dark mode";

  return (
    <button
      type="button"
      onClick={() => setTheme(isDark ? "light" : "dark")}
      aria-label="Dark mode"
      aria-pressed={isDark}
      title={action}
      className={cn(
        "pressable relative inline-flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-full text-ink-2 hover:bg-surface-2 hover:text-ink sm:size-10",
        className,
      )}
    >
      <Sun
        aria-hidden
        className={cn(
          "absolute size-[18px] transition-[transform,opacity] duration-300 ease-out motion-reduce:transition-none",
          isDark ? "rotate-90 scale-50 opacity-0" : "rotate-0 scale-100 opacity-100",
          !mounted && "opacity-0",
        )}
      />
      <Moon
        aria-hidden
        className={cn(
          "absolute size-[18px] transition-[transform,opacity] duration-300 ease-out motion-reduce:transition-none",
          isDark ? "rotate-0 scale-100 opacity-100" : "-rotate-90 scale-50 opacity-0",
        )}
      />
    </button>
  );
}
