import { cookies } from "next/headers";
import Link from "next/link";
import type { ReactNode } from "react";
import { logOut, requireLearner } from "@/auth";
import { syncSoon } from "@/sync";
import { parseTheme, THEME_COOKIE, ThemeChoice } from "@/ui";
import { DayKeeper } from "./day-keeper";
import { MainNav } from "./main-nav";
import { getToday } from "./today";

// Layouts do not protect the pages inside them: every page calls the guard as well.
export default async function LearnerLayout({ children }: { children: ReactNode }) {
  const { id } = await requireLearner();
  // Also makes up for what an earlier request could not finish.
  syncSoon(id);
  const theme = parseTheme((await cookies()).get(THEME_COOKIE)?.value);
  return (
    <>
      <DayKeeper day={await getToday()} />
      <a
        href="#main"
        className="bg-surface text-ink fixed top-3 left-3 z-10 -translate-y-20 rounded-lg px-4 py-3 focus:translate-y-0 print:hidden"
      >
        Skip to content
      </a>
      <header className="border-line border-b print:hidden">
        <div className="mx-auto flex max-w-(--page) flex-wrap items-center gap-x-4 px-5 sm:gap-x-8 sm:px-8">
          <Link href="/" className="py-4 font-semibold tracking-tight">
            Learning OS
          </Link>
          <div className="order-last w-full sm:order-none sm:w-auto">
            <MainNav />
          </div>
          <div className="ml-auto flex items-center gap-3">
            <ThemeChoice initial={theme} />
            <form action={logOut}>
              <button
                type="submit"
                className="text-muted hover:text-ink min-h-11 cursor-pointer rounded px-1 transition-colors"
              >
                Log out
              </button>
            </form>
          </div>
        </div>
      </header>
      <main id="main" tabIndex={-1} className="mx-auto max-w-(--page) px-5 py-10 outline-none sm:px-8 sm:py-16 print:p-0">
        {children}
      </main>
    </>
  );
}
