import Link from "next/link";
import { HeaderNav } from "@/landing/components/chrome/HeaderNav";
import { StyleSwitch } from "@/landing/components/chrome/StyleSwitch";
import { ThemeToggle } from "@/landing/components/chrome/ThemeToggle";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export function Header() {
  return (
    <header className="sticky top-0 z-50 border-b border-border/60 bg-background/80 backdrop-blur">
      <div className="mx-auto flex h-16 w-full max-w-6xl items-center gap-6 px-6">
        <Link href="/" className="text-lg font-semibold tracking-tight">
          CodeSage
        </Link>
        <HeaderNav />
        <div className="ml-auto flex items-center gap-2">
          <ThemeToggle />
          <StyleSwitch from="classic" />
          <Link href="/home" className={cn(buttonVariants({ size: "sm" }), "px-3")}>
            Бесплатный аудит
          </Link>
          <Link
            href="/login"
            className={cn(buttonVariants({ variant: "outline", size: "sm" }), "px-3")}
          >
            Войти
          </Link>
        </div>
      </div>
    </header>
  );
}
