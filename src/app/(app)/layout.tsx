import { Suspense } from "react";
import { connection } from "next/server";
import { getDb } from "@/db";
import { getDepartment } from "@/lib/scheduling";
import { AppPhoneMenu, AppSideMenu } from "@/components/app-menu";
import { Logo } from "@/components/logo";
import { UserMenu } from "@/components/user-menu";

/** SmartHub frame: white top bar, left icon menu on desktop, slide-out menu on a phone. */
export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-full flex-col">
      <header className="sticky top-0 z-30 flex items-center justify-between gap-3 border-b border-line bg-white px-4 py-3 md:px-6">
        <div className="flex items-center gap-3">
          <Suspense fallback={null}>
            <AppPhoneMenu />
          </Suspense>
          <Logo />
        </div>
        <Suspense fallback={null}>
          <TopBarRight />
        </Suspense>
      </header>
      <div className="flex flex-1">
        <Suspense fallback={<aside className="hidden w-[100px] shrink-0 bg-white shadow-menu md:block" />}>
          <AppSideMenu />
        </Suspense>
        <main className="min-w-0 flex-1 px-4 pb-12 pt-6 md:px-10 md:pt-8">{children}</main>
      </div>
    </div>
  );
}

async function TopBarRight() {
  await connection();
  const dept = await getDepartment(getDb()).catch(() => null);
  return <UserMenu department={dept?.name ?? "SmartSchedule"} />;
}
