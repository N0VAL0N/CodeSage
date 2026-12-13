"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

import { AssignmentList } from "@/components/classes/AssignmentList";
import { ClassTabs } from "@/components/classes/ClassTabs";
import { fetchClass, type ClassLoad } from "@/lib/client/assignments";

/** Все задания класса. Три последних живут на обзоре, здесь — полный список. */
export function ClassAssignments({ classId }: { classId: string }) {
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

  if (load === null) return <p className="text-sm text-muted-foreground">Загружаем класс…</p>;

  if (load.state !== "ready" || !load.item) {
    return (
      <div className="rounded-xl border border-border/60 p-4 text-sm text-muted-foreground">
        <p>{load.error ?? "Класс доступен после входа."}</p>
        <Link href="/classes" className="mt-3 inline-block underline underline-offset-4">
          ← Все классы
        </Link>
      </div>
    );
  }

  const isTeacher = load.item.role === "teacher";

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-5">
      <header>
        <Link href={`/classes/${classId}`} className="text-xs text-muted-foreground underline-offset-4 hover:underline">
          ← {load.item.name}
        </Link>
        <h1 className="mt-3 text-3xl font-semibold tracking-tight">Задания</h1>
      </header>
      <ClassTabs classId={classId} isTeacher={isTeacher} />
      <AssignmentList
        classId={classId}
        emptyText={
          isTeacher
            ? "Заданий пока нет. Создайте первое во вкладке «Новое задание»."
            : "Преподаватель ещё не добавил задания."
        }
      />
    </div>
  );
}
