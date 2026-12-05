import { Skeleton } from "@/components/ui/display";

/**
 * Placeholder every workspace page shows while the signed-in user's data streams
 * in. Pages wrap their content in <Suspense fallback={<PageSkeleton />}> so a tap
 * never waits on the server; the placeholder fades in only after 150 ms, so a page
 * that arrives sooner never flashes it.
 */
export function PageSkeleton() {
  return (
    <div className="animate-skeleton-in space-y-6" aria-busy="true" aria-label="Loading">
      <div className="space-y-2">
        <Skeleton className="h-8 w-56 max-w-[70%]" />
        <Skeleton className="h-4 w-80 max-w-full" />
      </div>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {Array.from({ length: 6 }).map((_, i) => (
          <Skeleton key={i} className="h-32" />
        ))}
      </div>
    </div>
  );
}
