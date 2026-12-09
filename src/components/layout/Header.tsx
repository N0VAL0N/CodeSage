import Link from "next/link";

const navItems = [
  { href: "/how-it-works", label: "How it works" },
  { href: "/security", label: "Security" },
  { href: "/pricing", label: "Pricing" },
  { href: "/business", label: "Business" },
];

export function Header() {
  return (
    <header className="border-b border-border/60">
      <div className="mx-auto flex h-16 w-full max-w-6xl items-center justify-between gap-6 px-6">
        <Link href="/" className="text-lg font-semibold tracking-tight">
          CodeSage
        </Link>
        <nav className="hidden items-center gap-6 text-sm text-muted-foreground md:flex">
          {navItems.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              className="transition-colors hover:text-foreground"
            >
              {item.label}
            </Link>
          ))}
        </nav>
        <Link
          href="/app"
          className="text-sm font-medium text-foreground transition-colors hover:text-muted-foreground"
        >
          Open app
        </Link>
      </div>
    </header>
  );
}
