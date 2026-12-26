import Card from "@/components/landing-v2/Card";
import Cta from "@/components/landing-v2/Cta";
import Faq from "@/components/landing-v2/Faq";
import Hero from "@/components/landing-v2/Hero";
import Reveal from "@/components/landing-v2/Reveal";
import Section from "@/components/landing-v2/Section";
import {
  auditJson,
  secCategories,
  secFaq,
  secGo,
  secHow,
  secNotPromise,
  secStay,
} from "@/lib/landing-v2/content";

export const metadata = {
  title: "Безопасность",
};

export default function LandingV2Security() {
  return (
    <>
      <Hero
        eyebrow="Безопасность"
        title="Секреты не покидают устройство"
        lead="Маскировка включается до отправки и не выключается политикой. В модель уходит структура кода, а не твои ключи, пароли и персональные данные."
        primary={["Проверить на своём проекте", "/project"]}
        secondary={["Для ИБ-отдела", "/landing/business"]}
        img="/images/security-shield.png"
        alt="Щит маскировки на потоке данных"
      />

      <Section
        eyebrow="Что остаётся, а что уходит"
        title="Граница проходит по значениям: структура кода уходит, содержимое — нет."
      >
        <div className="grid gap-6 md:grid-cols-2">
          <div className="card">
            <p className="font-semibold">Остаётся на устройстве</p>
            <ul className="mt-4 space-y-2 text-sm text-lp-muted">
              {secStay.map((s) => (
                <li key={s} className="flex gap-3">
                  <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-lp-brand-glow" />
                  {s}
                </li>
              ))}
            </ul>
          </div>
          <div className="card">
            <p className="font-semibold">Уходит в модель</p>
            <ul className="mt-4 space-y-2 text-sm text-lp-muted">
              {secGo.map((s) => (
                <li key={s} className="flex gap-3">
                  <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-lp-brand-glow" />
                  {s}
                </li>
              ))}
            </ul>
          </div>
        </div>
        <p className="mt-4 text-sm text-lp-muted">
          Правило простое: если строка содержит значение, которое нельзя показывать в чужом логе,
          — она маскируется.
        </p>
      </Section>

      <Section
        eyebrow="Категории данных"
        title="Политика проекта определяет исключения, но не отменяет базовые правила."
      >
        <div className="overflow-x-auto rounded-2xl border border-lp-line">
          <table>
            <thead>
              <tr>
                {secCategories.head.map((h: string) => (
                  <th key={h}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {secCategories.rows.map((r: string[]) => (
                <tr key={r[0]}>
                  {r.map((c: string, j: number) => (
                    <td key={j} className={j === 0 ? "" : "text-lp-muted"}>
                      {c}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Section>

      <Section eyebrow="Как это устроено">
        <div className="grid gap-6 md:grid-cols-2">
          {secHow.map(([icon, t, d], i) => (
            <Reveal key={t} delay={i * 0.05}>
              <Card icon={icon} title={t} text={d} />
            </Reveal>
          ))}
        </div>
      </Section>

      <Section
        eyebrow="Аудит-отчёт, который собирается без модели"
        title="Каждая сессия оставляет запись: сколько ушло, что было замаскировано, кто открывал блоки вручную. Отчёт выгружается за период и прикладывается к внутреннему согласованию."
      >
        <ul className="mb-6 space-y-2 text-sm text-lp-muted">
          {[
            "Ноль обращений к LLM при формировании отчёта",
            "Хэши содержимого вместо самого содержимого",
            "Ручные разблокировки — с основанием и подписью",
          ].map((x) => (
            <li key={x}>{x}</li>
          ))}
        </ul>
        <div className="rounded-2xl border border-lp-line bg-lp-ink/60 p-6 font-mono text-xs text-lp-muted">
          <p className="mb-3 text-lp-brand-glow">AUDIT.JSON</p>
          <pre className="overflow-x-auto whitespace-pre">{auditJson}</pre>
        </div>
      </Section>

      <Section
        eyebrow="Чего мы не обещаем"
        title="Честные ограничения важнее красивых гарантий: с ними проще пройти внутреннее согласование."
      >
        <div className="space-y-4">
          {secNotPromise.map((t) => (
            <Reveal key={t} delay={0.04}>
              <div className="card text-sm text-lp-muted">— {t}</div>
            </Reveal>
          ))}
        </div>
      </Section>

      <Section
        eyebrow="Вопросы про безопасность"
        title="Если нужен ответ под конкретный регламент — напиши, разберём на созвоне."
      >
        <Faq items={secFaq} />
      </Section>

      <Cta
        title="Проверь на своём проекте"
        text="Загрузи репозиторий: увидишь, какие файлы и строки маскируются, ещё до первого запроса к модели."
        btn={["Открыть workspace", "/project"]}
      />
    </>
  );
}
