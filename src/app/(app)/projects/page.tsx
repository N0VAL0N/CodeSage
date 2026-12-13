import type { Metadata } from "next";
import Link from "next/link";

import { ProjectsPanel } from "@/components/app/ProjectsPanel";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export const metadata: Metadata = {
  title: "Проекты",
  description: "Проекты на устройстве: открыть, продолжить или загрузить новый.",
};

export default function ProjectsPage() {
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-8">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-sm text-muted-foreground">Воркспейс</p>
          <h1 className="mt-3 text-3xl font-semibold tracking-tight">Проекты</h1>
          <p className="mt-3 max-w-2xl text-muted-foreground">
            Список живёт в браузере: скелет проекта и метаданные, без тел файлов. Проекты старше
            восьмого вытесняются автоматически — квота localStorage общая с песочницей.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/project/new?create=1"
            className={cn(buttonVariants({ size: "lg", variant: "outline" }), "h-10 shrink-0 px-5")}
          >
            Создать с нуля
          </Link>
          <Link
            href="/project/new"
            className={cn(buttonVariants({ size: "lg" }), "h-10 shrink-0 px-5")}
          >
            Загрузить проект
          </Link>
        </div>
      </header>

      <ProjectsPanel showHeader={false} />
    </div>
  );
}
