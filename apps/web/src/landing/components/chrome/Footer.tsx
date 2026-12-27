import Link from "next/link";

const productLinks = [
  { href: "/how-it-works", label: "Как это работает" },
  { href: "/pricing", label: "Цены" },
  { href: "/home", label: "Приложение" },
  { href: "/support", label: "Поддержка" },
];

const companyLinks = [
  { href: "/security", label: "Безопасность" },
  { href: "/business", label: "Бизнесу" },
];

export function Footer() {
  return (
    <footer className="border-t border-border/60">
      <div className="mx-auto grid w-full max-w-6xl gap-10 px-6 py-12 sm:grid-cols-2 lg:grid-cols-4">
        <div className="lg:col-span-2">
          <p className="text-lg font-semibold tracking-tight">CodeSage</p>
          <p className="mt-2 max-w-sm text-sm text-muted-foreground">
            AI-наставник, который не пишет код за тебя: учит читать, проверять и вести код, который
            пишут нейросети.
          </p>
        </div>
        <div>
          <p className="text-sm font-medium">Продукт</p>
          <ul className="mt-3 space-y-2 text-sm text-muted-foreground">
            {productLinks.map((item) => (
              <li key={item.href}>
                <Link href={item.href} className="transition-colors hover:text-foreground">
                  {item.label}
                </Link>
              </li>
            ))}
          </ul>
        </div>
        <div>
          <p className="text-sm font-medium">Компания</p>
          <ul className="mt-3 space-y-2 text-sm text-muted-foreground">
            {companyLinks.map((item) => (
              <li key={item.href}>
                <Link href={item.href} className="transition-colors hover:text-foreground">
                  {item.label}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      </div>
      <div className="border-t border-border/60">
        <div className="mx-auto w-full max-w-6xl px-6 py-6 text-sm text-muted-foreground">
          &copy; 2026 CodeSage
        </div>
      </div>
    </footer>
  );
}
