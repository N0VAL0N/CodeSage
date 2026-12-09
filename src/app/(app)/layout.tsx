import Link from "next/link";

export default function AppLayout({ children }: LayoutProps<"/">) {
  return (
    <div className="flex flex-1">
      <aside className="hidden w-60 shrink-0 flex-col border-r border-border/60 p-4 md:flex">
        <Link href="/" className="text-lg font-semibold tracking-tight">
          CodeSage
        </Link>
        <nav className="mt-6 flex flex-col gap-2 text-sm text-muted-foreground">
          <Link href="/app" className="transition-colors hover:text-foreground">
            Dashboard
          </Link>
        </nav>
      </aside>
      <main className="flex flex-1 flex-col p-6">{children}</main>
    </div>
  );
}
