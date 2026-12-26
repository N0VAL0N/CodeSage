import Link from "next/link";

export default function Footer() {
  return (
    <footer className="mt-24 border-t border-lp-line">
      <div className="mx-auto grid max-w-6xl gap-10 px-4 py-14 md:grid-cols-3">
        <div>
          <p className="font-bold">CodeSage</p>
          <p className="mt-3 max-w-xs text-sm text-lp-muted">
            AI-наставник, который не пишет код за тебя: учит читать, проверять и вести код,
            который пишут нейросети.
          </p>
        </div>
        <div>
          <p className="mb-3 text-sm font-semibold">Продукт</p>
          <ul className="space-y-2 text-sm text-lp-muted">
            <li>
              <Link href="/landing/how-it-works" className="hover:text-lp-fg">
                Как это работает
              </Link>
            </li>
            <li>
              <Link href="/landing/pricing" className="hover:text-lp-fg">
                Цены
              </Link>
            </li>
            <li>
              <Link href="/support" className="hover:text-lp-fg">
                Поддержка
              </Link>
            </li>
            <li>
              <Link href="/home" className="hover:text-lp-fg">
                Приложение
              </Link>
            </li>
            <li>
              <Link href="/" className="hover:text-lp-fg">
                Основной сайт
              </Link>
            </li>
          </ul>
        </div>
        <div>
          <p className="mb-3 text-sm font-semibold">Компания</p>
          <ul className="space-y-2 text-sm text-lp-muted">
            <li>
              <Link href="/landing/security" className="hover:text-lp-fg">
                Безопасность
              </Link>
            </li>
            <li>
              <Link href="/landing/business" className="hover:text-lp-fg">
                Бизнесу
              </Link>
            </li>
            <li>
              <Link href="/landing/universities" className="hover:text-lp-fg">
                ВУЗам
              </Link>
            </li>
          </ul>
        </div>
      </div>
      <p className="border-t border-lp-line px-4 py-6 text-center text-xs text-lp-muted">
        © 2026 CodeSage
      </p>
    </footer>
  );
}
