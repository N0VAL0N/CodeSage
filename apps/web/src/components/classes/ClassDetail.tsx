"use client";

import { Check, Copy, GraduationCap, KeyRound, Plus, User } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";

import { AssignmentList } from "@/components/classes/AssignmentList";
import { ClassTabs } from "@/components/classes/ClassTabs";
import { Button, buttonVariants } from "@/components/ui/button";
import { fetchClass, type ClassLoad } from "@/lib/client/assignments";
import { cn } from "@/lib/utils";

/** Сколько держать подпись «Скопирован» на кнопке кода приглашения. */
const COPY_FEEDBACK_MS = 1500;

const ACTIONS = [
  {
    path: "dashboard",
    title: "Дашборд класса",
    hint: "Обзор, студенты, отчёты и настройки в одном месте.",
  },
  {
    path: "keys",
    title: "Ключи учеников",
    hint: "Личные ключи «Имя → Ключ»: ученик вводит код в профиле и попадает в класс.",
  },
  {
    path: "reports",
    title: "Отчёты по студентам",
    hint: "Таблица: кто сдал, кто застрял и на каком задании.",
  },
  {
    path: "assignments/new",
    title: "Новое задание с агентом",
    hint: "Черновик задания из темы урока — с тестами и стартовыми файлами.",
  },
] as const;

/**
 * Обзор класса: шапка с кодом приглашения, вкладки, три последних задания и
 * быстрые действия преподавателя. Студент отсюда открывает задание в песочнице.
 */
export function ClassDetail({ classId }: { classId: string }) {
  const [load, setLoad] = useState<ClassLoad | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void fetchClass(classId).then((result) => {
      if (!cancelled) setLoad(result);
    });
    return () => {
      cancelled = true;
    };
  }, [classId]);

  function copyInviteCode(value: string) {
    if (typeof navigator === "undefined" || !navigator.clipboard) return;
    void navigator.clipboard.writeText(value).then(() => {
      setCopied(true);
      window.setTimeout(() => setCopied(false), COPY_FEEDBACK_MS);
    });
  }

  if (load === null) {
    return <p className="text-sm text-muted-foreground">Загружаем класс…</p>;
  }

  if (load.state === "guest") {
    return (
      <div className="rounded-xl border border-border/60 p-4 text-sm text-muted-foreground">
        <p className="text-foreground">Класс доступен после входа.</p>
        <div className="mt-3 flex gap-3">
          <Link href="/login" className="text-foreground underline underline-offset-4">
            Войти
          </Link>
          <Link href="/register" className="text-foreground underline underline-offset-4">
            Создать аккаунт
          </Link>
        </div>
      </div>
    );
  }

  if (load.state === "error" || !load.item) {
    return (
      <div className="rounded-xl border border-destructive/40 bg-destructive/10 p-4 text-sm text-destructive">
        <p>{load.error ?? "Класс не найден."}</p>
        <Link href="/classes" className="mt-3 inline-block underline underline-offset-4">
          ← Все классы
        </Link>
      </div>
    );
  }

  const item = load.item;
  const isTeacher = item.role === "teacher";
  const RoleIcon = isTeacher ? GraduationCap : User;

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-5">
      <header className="rounded-2xl border border-border/60 p-5">
        <Link href="/classes" className="text-xs text-muted-foreground underline-offset-4 hover:underline">
          ← Все классы
        </Link>
        <div className="mt-3 flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-3xl font-semibold tracking-tight text-balance">{item.name}</h1>
              <span
                className={cn(
                  "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium",
                  isTeacher
                    ? "border-primary/30 bg-primary/10 text-primary"
                    : "border-border/60 bg-muted text-muted-foreground",
                )}
              >
                <RoleIcon className="size-3" aria-hidden="true" />
                {isTeacher ? "Преподаватель" : "Студент"}
              </span>
            </div>
            <p className="mt-2 text-sm text-muted-foreground">
              Участников: <span className="font-medium text-foreground">{item.members}</span>
            </p>
          </div>
          {isTeacher ? (
            <Link
              href={`/classes/${classId}/assignments/new`}
              className={cn(buttonVariants({ size: "sm" }), "shrink-0")}
            >
              <Plus className="size-4" aria-hidden="true" />
              Создать задание
            </Link>
          ) : null}
        </div>
        {item.description ? (
          <p className="mt-3 max-w-2xl text-sm leading-6 text-muted-foreground">{item.description}</p>
        ) : null}
        <div className="mt-4 flex flex-wrap items-center gap-2 rounded-xl border border-border/60 bg-muted/30 p-3">
          <KeyRound className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          <span className="text-xs text-muted-foreground">Код приглашения</span>
          <span className="font-mono text-sm font-medium">{item.inviteCode}</span>
          <Button
            variant="outline"
            size="sm"
            className="ml-auto h-8"
            onClick={() => copyInviteCode(item.inviteCode)}
          >
            {copied ? (
              <Check className="size-3.5" aria-hidden="true" />
            ) : (
              <Copy className="size-3.5" aria-hidden="true" />
            )}
            {copied ? "Скопирован" : "Копировать"}
          </Button>
        </div>
      </header>

      <ClassTabs classId={classId} isTeacher={isTeacher} />

      <section className="flex flex-col gap-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-lg font-medium">Последние задания</h2>
          <Link
            href={`/classes/${classId}/assignments`}
            className="text-xs text-muted-foreground underline underline-offset-4 hover:text-foreground"
          >
            Все задания →
          </Link>
        </div>
        <AssignmentList
          classId={classId}
          limit={3}
          allHref={`/classes/${classId}/assignments`}
          emptyText={
            isTeacher
              ? "Заданий пока нет. Создайте первое — или попросите агента в конструкторе."
              : "Преподаватель ещё не добавил задания."
          }
        />
      </section>

      {isTeacher ? (
        <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {ACTIONS.map((action) => (
            <Link
              key={action.path}
              href={`/classes/${classId}/${action.path}`}
              className="rounded-2xl border border-border/60 p-4 transition-colors hover:border-foreground/25 hover:bg-muted/20"
            >
              <p className="text-sm font-medium">{action.title}</p>
              <p className="mt-1 text-xs leading-5 text-muted-foreground">{action.hint}</p>
            </Link>
          ))}
        </section>
      ) : (
        <p className="rounded-xl border border-dashed border-border/60 p-4 text-xs leading-5 text-muted-foreground">
          Откройте задание выше — оно поднимется в песочнице с файлами класса. Сдача прогоняет
          скрытые тесты на сервере, результат увидит преподаватель.
        </p>
      )}
    </div>
  );
}
