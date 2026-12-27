import Link from "next/link";

/**
 * Вход и регистрация — без сайдбара: одна колонка и ничего лишнего.
 * `LayoutProps<'/'>` генерирует `next typegen` (первый шаг `pnpm check-types`).
 */
export default function AuthLayout({ children }: LayoutProps<"/">) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center px-6 py-16">
      <Link href="/" className="text-lg font-semibold tracking-tight">
        CodeSage
      </Link>
      <div className="mt-8 w-full max-w-sm">{children}</div>
    </div>
  );
}
