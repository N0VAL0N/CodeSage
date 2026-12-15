"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

import { AssignmentList } from "@/components/classes/AssignmentList";
import { ClassTabs } from "@/components/classes/ClassTabs";
import { buttonVariants } from "@/components/ui/button";
import { fetchClass, type ClassLoad } from "@/lib/client/assignments";
import { cn } from "@/lib/utils";

/**
 * Обзор класса: шапка, навигация по вкладкам и три последних задания.
 * Преподаватель отсюда уходит в конструктор и отчёты, студент — в песочницу.
 */
export function ClassDetail({ classId }: { classId: string }) {
  const [load, setLoad] = useState<ClassLoad | null>(null);

  useEffect(() => {
    let cancelled = false;
    void fetchClass(classId).then((result) => {
      if (!cancelled) setLoad(result);
    });
    return () => {
      cancelled = true;
    };
  }, [classId]);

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

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-5">
      <header>
        <Link href="/classes" className="text-xs text-muted-foreground underline-offset-4 hover:underline">
          ← Все классы
        </Link>
        <div className="mt-3 flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-3xl font-semibold tracking-tight">{item.name}</h1>
            <p className="mt-1 text-xs text-muted-foreground">
              {isTeacher ? "Преподаватель" : "Студент"} · участников: {item.members}
            </p>
          </div>
          {isTeacher ? (
            <Link
              href={`/classes/${classId}/assignments/new`}
              className={cn(buttonVariants({ size: "sm" }), "shrink-0")}
            >
              Создать задание
            </Link>
          ) : null}
        </div>
        {item.description ? (
          <p className="mt-3 text-sm leading-6 text-muted-foreground">{item.description}</p>
        ) : null}
        <p className="mt-2 text-xs text-muted-foreground">
          Код приглашения: <span className="font-mono text-foreground">{item.inviteCode}</span>
        </p>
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
        <section className="flex flex-wrap gap-3 rounded-xl border border-border/60 p-4">
          <Link
            href={`/classes/${classId}/dashboard`}
            className={cn(buttonVariants({ size: "sm" }))}
          >
            Мои классы
          </Link>
          <Link
            href={`/classes/${classId}/reports`}
            className={cn(buttonVariants({ variant: "outline", size: "sm" }))}
          >
            Отчёты по студентам
          </Link>
          <Link
            href={`/classes/${classId}/assignments/new`}
            className={cn(buttonVariants({ variant: "outline", size: "sm" }))}
          >
            Новое задание с агентом
          </Link>
        </section>
      ) : null}
    </div>
  );
}
