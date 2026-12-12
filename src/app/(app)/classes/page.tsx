import type { Metadata } from "next";

import { AssignmentsPanel } from "@/components/classes/AssignmentsPanel";
import { ClassesPanel } from "@/components/classes/ClassesPanel";

export const metadata: Metadata = {
  title: "Классы",
  description: "Учебные группы: создать класс, войти по коду, задания и сдачи.",
};

export default function ClassesPage() {
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-8">
      <header>
        <p className="text-sm text-muted-foreground">Группы</p>
        <h1 className="mt-3 text-3xl font-semibold tracking-tight">Классы</h1>
        <p className="mt-3 max-w-2xl text-muted-foreground">
          Преподаватель создаёт класс и раздаёт код — студенты входят по нему. Роли и участники
          хранятся в БД, поэтому классы видны с любого устройства после входа.
        </p>
      </header>

      <ClassesPanel />

      <section className="flex flex-col gap-3">
        <div>
          <h2 className="text-xl font-semibold tracking-tight">Задания</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Задание открывается в песочнице: агент работает только с его файлами, а сдача уходит
            преподавателю. В режиме задания токены не списываются.
          </p>
        </div>
        <AssignmentsPanel />
      </section>
    </div>
  );
}
