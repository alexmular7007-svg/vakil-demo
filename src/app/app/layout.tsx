import type { Metadata } from "next";
import { Suspense } from "react";
import { eq } from "drizzle-orm";
import { AppShell } from "@/components/app/app-shell";
import { UserMenu } from "@/components/app/user-menu";
import { Skeleton } from "@/components/ui/display";
import { getCurrentUser } from "@/lib/auth/dal";
import { db } from "@/lib/db";
import { advocateProfiles } from "@/lib/db/schema";

// Every workspace page depends on the signed-in user, so pages stream behind
// loading.tsx instead of being prefetched as static shells.
export const instant = false;

export const metadata: Metadata = {
  title: { default: "Workspace", template: "%s · Vaakil AI" },
  robots: { index: false, follow: false },
};

async function UserSlot() {
  // Every workspace page signs the visitor out to /login with its own address
  // (requireUser("/app/…")). Redirecting here too raced those and sent people
  // back to /app instead of the page they asked for, so this slot just renders
  // nothing without a session.
  const user = await getCurrentUser();
  if (!user) return null;
  const [adv] = await db
    .select({ status: advocateProfiles.verificationStatus })
    .from(advocateProfiles)
    .where(eq(advocateProfiles.userId, user.id))
    .limit(1);
  return (
    <UserMenu
      user={{
        name: user.name,
        email: user.email,
        role: user.role,
        image: user.image,
        advocateVerified: adv?.status === "verified",
      }}
    />
  );
}

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <AppShell
      userSlot={
        <Suspense fallback={<Skeleton className="size-9 rounded-full xl:h-10 xl:w-40 xl:rounded-md" />}>
          <UserSlot />
        </Suspense>
      }
    >
      {children}
    </AppShell>
  );
}
