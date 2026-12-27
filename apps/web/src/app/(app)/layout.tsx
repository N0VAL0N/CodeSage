import Link from "next/link";

import { AppNav } from "@/components/app/AppNav";
import { AuthStatus } from "@/components/auth/AuthStatus";

// `LayoutProps<'/'>` генерирует `next typegen` (первый шаг `pnpm check-types`).
export default function AppLayout({ children }: LayoutProps<"/">) {
  return (
    <div className="flex flex-1">
      <aside className="hidden w-60 shrink-0 flex-col border-r border-border/60 p-4 md:flex">
        <Link href="/" className="text-lg font-semibold tracking-tight">
          CodeSage
        </Link>
        <AppNav />
        <div className="mt-auto flex flex-col gap-3 pt-6 text-xs">
          <AuthStatus />
          <Link
            href="/profile#plans"
            className="text-muted-foreground underline underline-offset-4 hover:text-foreground"
          >
            Тарифы и квоты
          </Link>
        </div>
      </aside>
      <main className="flex min-w-0 flex-1 flex-col p-6">{children}</main>
    </div>
  );
}

