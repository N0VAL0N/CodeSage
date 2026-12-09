import Link from "next/link";

import { AppNav } from "@/components/app/AppNav";

export default function AppLayout({ children }: LayoutProps<"/">) {
  return (
    <div className="flex flex-1">
      <aside className="hidden w-60 shrink-0 flex-col border-r border-border/60 p-4 md:flex">
        <Link href="/" className="text-lg font-semibold tracking-tight">
          CodeSage
        </Link>
        <AppNav />
        <div className="mt-auto pt-6 text-xs text-muted-foreground">
          <p>Free</p>
          <p className="mt-1">0 из 3 сессий использовано</p>
          <Link
            href="/pricing"
            className="mt-3 inline-block text-foreground underline underline-offset-4"
          >
            Сравнить тарифы
          </Link>
        </div>
      </aside>
      <main className="flex min-w-0 flex-1 flex-col p-6">{children}</main>
    </div>
  );
}

