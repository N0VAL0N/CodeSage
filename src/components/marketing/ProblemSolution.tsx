const problems = [
  {
    audience: "Человек",
    title: "Код есть — понимания нет",
    points: [
      "На legacy-коде выигрыш AI падает до ≤10%, дублирование растёт на 81%, churn за две недели — +15% (DORA, GitClear, 2026).",
      "Джуны проваливают собеседования: там проверяют умение читать чужой код, а не промптить.",
      "«Переопределить переменную», «почему кэш не работает», «где утечка памяти» — уместные вопросы, на которые модель отвечает в последнюю очередь: она пишет код, а не учит его понимать.",
    ],
  },
  {
    audience: "Компания",
    title: "ИИ в работе — политики нет",
    points: [
      "Объём данных в GenAI вырос больше чем в 30 раз за год. В утечках политик 59% — регулируемые данные, 11% — исходный код, 9% — ключи и пароли (Netskope, 2025/2026).",
      "Оформленные AI-политики есть только у 34% компаний, и те соблюдают их частично. Лидеров — 7% (Gartner, 2026).",
      "Запреты не работают: сотрудники фотографируют экраны на личный телефон, а компания остаётся без следов и без доказательств.",
    ],
  },
];

export function ProblemSolution() {
  return (
    <section className="border-b border-border/60">
      <div className="mx-auto w-full max-w-6xl px-6 py-20">
        <h2 className="max-w-2xl text-3xl font-semibold tracking-tight text-balance sm:text-4xl">
          Вайб-кодинг стал массовым. Понимание — нет.
        </h2>
        <div className="mt-12 grid gap-6 md:grid-cols-2">
          {problems.map((problem) => (
            <div key={problem.audience} className="rounded-2xl border border-border/60 p-6">
              <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
                {problem.audience}
              </p>
              <p className="mt-3 text-xl font-semibold tracking-tight">{problem.title}</p>
              <ul className="mt-5 space-y-4 text-sm leading-6 text-muted-foreground">
                {problem.points.map((point) => (
                  <li key={point} className="flex gap-3">
                    <span
                      aria-hidden
                      className="mt-2.5 size-1.5 shrink-0 rounded-full bg-foreground/40"
                    />
                    <span>{point}</span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
        <p className="mt-12 max-w-2xl text-lg text-muted-foreground">
          Спрос на «понимание кода» и «безопасную работу с ИИ» существует — готового предложения
          нет.
        </p>
      </div>
    </section>
  );
}
