"use client";

import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import { Check, Copy, KeyRound, Plus, ShieldCheck } from "lucide-react";

import { ClassTabs } from "@/components/classes/ClassTabs";
import { Button } from "@/components/ui/button";
import { fetchClass } from "@/lib/client/assignments";
import {
  createClassKey,
  fetchClassKeys,
  type ClassKeyItem,
  type ClassKeyLicense,
  type ClassKeysLoad,
} from "@/lib/client/class-keys";

const FIELD =
  "w-full rounded-lg border border-border/60 bg-background px-3 py-2 text-sm outline-none transition-colors focus-visible:ring-3 focus-visible:ring-ring/50";

const CARD = "rounded-2xl border border-border/60 p-4";

/** Сколько держать подпись «Скопирован» на кнопке ключа. */
const COPY_FEEDBACK_MS = 1500;

function formatDate(value: string | null): string {
  if (!value) return "—";
  return new Date(value).toLocaleDateString("ru-RU");
}

function LicenseLine({ license }: { license: ClassKeyLicense | null }) {
  if (!license) {
    return (
      <p className="rounded-xl border border-dashed border-border/60 p-3 text-xs leading-5 text-muted-foreground">
        Активной лицензии нет: ключи учеников печатаются из мест лицензии.{" "}
        <Link href="/profile#plans" className="text-foreground underline underline-offset-4">
          Купить или активировать лицензию →
        </Link>
      </p>
    );
  }

  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border border-border/60 bg-muted/30 p-3 text-xs text-muted-foreground">
      <ShieldCheck className="size-4 shrink-0 text-foreground" aria-hidden="true" />
      <span className="text-foreground">{license.kindName}</span>
      <span>
        мест: <span className="font-medium text-foreground">{license.seats}</span>
      </span>
      <span>
        выдано ключей: <span className="font-medium text-foreground">{license.issuedKeys}</span>
      </span>
      <span>
        свободно:{" "}
        <span className={license.seatsLeft > 0 ? "font-medium text-foreground" : "font-medium text-destructive"}>
          {license.seatsLeft}
        </span>
      </span>
      <span>до {formatDate(license.validUntil)}</span>
    </div>
  );
}

function KeyRow({
  item,
  copied,
  onCopy,
}: {
  item: ClassKeyItem;
  copied: string | null;
  onCopy: (code: string) => void;
}) {
  const usedBy = item.usedBy;

  return (
    <li className="flex flex-wrap items-center gap-3 rounded-xl border border-border/60 p-3">
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium">{item.name ?? "Без имени"}</p>
        <p className="mt-0.5 font-mono text-xs text-muted-foreground">{item.code}</p>
      </div>

      <span
        className={
          item.used
            ? "rounded-full border border-border/60 bg-muted px-2 py-0.5 text-[11px] text-muted-foreground"
            : "rounded-full border border-primary/30 bg-primary/10 px-2 py-0.5 text-[11px] text-primary"
        }
      >
        {item.used
          ? `Активирован: ${usedBy?.name?.trim() || usedBy?.email || "ученик"}`
          : "Свободен"}
      </span>

      <button
        type="button"
        onClick={() => onCopy(item.code)}
        className="inline-flex items-center gap-1 rounded-lg border border-border/60 bg-background px-2 py-1 text-[11px] text-muted-foreground transition-colors hover:text-foreground"
      >
        {copied === item.code ? (
          <Check className="size-3 text-success" aria-hidden="true" />
        ) : (
          <Copy className="size-3" aria-hidden="true" />
        )}
        {copied === item.code ? "Скопирован" : "Копировать"}
      </button>
    </li>
  );
}

/**
 * Личные ключи учеников класса.
 *
 * Преподаватель печатает пару «Имя → Ключ», отдаёт её ученику, а тот вводит
 * ключ в профиле: тариф лицензии, место в ней и запись в этот класс приходят
 * одним действием. Экран доступен только преподавателю — сервер отвечает 404
 * студенту, и здесь это выглядит как обычное «недоступно».
 */
export function ClassKeys({ classId }: { classId: string }) {
  const [load, setLoad] = useState<ClassKeysLoad | null>(null);
  const [isTeacher, setIsTeacher] = useState<boolean | null>(null);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [created, setCreated] = useState<ClassKeyItem | null>(null);
  const [copied, setCopied] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    void fetchClass(classId).then((result) => {
      if (cancelled) return;
      setIsTeacher(result.item?.role === "teacher");

      void fetchClassKeys(classId).then((keys) => {
        if (!cancelled) setLoad(keys);
      });
    });

    return () => {
      cancelled = true;
    };
  }, [classId]);

  function copy(value: string) {
    if (typeof navigator === "undefined" || !navigator.clipboard) return;
    void navigator.clipboard.writeText(value).then(() => {
      setCopied(value);
      window.setTimeout(() => {
        setCopied((current) => (current === value ? null : current));
      }, COPY_FEEDBACK_MS);
    });
  }

  async function handleCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (name.trim().length === 0) return;

    setBusy(true);
    setError(null);
    setNotice(null);
    setCreated(null);

    const result = await createClassKey(classId, name);
    setBusy(false);

    if (!result.ok || !result.key) {
      setError(result.error ?? "Не получилось создать ключ.");
      return;
    }

    const key = result.key;
    setName("");
    setCreated(key);
    setNotice(`Ключ для «${key.name ?? "ученика"}» создан: передайте ему имя и код.`);
    setLoad((current) =>
      current
        ? {
            ...current,
            keys: [key, ...current.keys],
            license: result.license ?? current.license,
          }
        : current,
    );
  }

  if (load === null) {
    return <p className="text-sm text-muted-foreground">Загружаем ключи…</p>;
  }

  if (load.state === "guest") {
    return (
      <div className="rounded-xl border border-border/60 p-4 text-sm text-muted-foreground">
        <p className="text-foreground">Ключи учеников доступны преподавателю после входа.</p>
        <Link href="/login" className="mt-3 inline-block text-foreground underline underline-offset-4">
          Войти
        </Link>
      </div>
    );
  }

  const available = isTeacher === true && load.state === "ready";

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-5">
      <header className="rounded-2xl border border-border/60 p-5">
        <Link href={`/classes/${classId}`} className="text-xs text-muted-foreground underline-offset-4 hover:underline">
          ← Класс
        </Link>
        <div className="mt-3 flex items-start gap-3">
          <span
            aria-hidden="true"
            className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary"
          >
            <KeyRound className="size-4" />
          </span>
          <div className="min-w-0">
            <h1 className="text-2xl font-semibold tracking-tight">Ключи учеников</h1>
            <p className="mt-1 max-w-2xl text-sm leading-6 text-muted-foreground">
              Личный ключ — это пара «Имя → Ключ». Ученик вводит код в профиле и сразу получает тариф,
              место в лицензии и запись в этот класс. Код показывается преподавателю целиком: его
              диктуют или пересылают.
            </p>
          </div>
        </div>
      </header>

      {isTeacher === null ? null : <ClassTabs classId={classId} isTeacher={isTeacher} />}

      {load.state === "error" || !available ? (
        <p className="rounded-xl border border-dashed border-border/60 p-4 text-sm text-muted-foreground">
          {load.error ?? "Ключи класса доступны только преподавателю."}
        </p>
      ) : (
        <ClassKeysBody
          load={load}
          name={name}
          onName={setName}
          busy={busy}
          error={error}
          notice={notice}
          created={created}
          copied={copied}
          onCopy={copy}
          onCreate={handleCreate}
        />
      )}
    </div>
  );
}

interface ClassKeysBodyProps {
  load: ClassKeysLoad;
  name: string;
  onName: (value: string) => void;
  busy: boolean;
  error: string | null;
  notice: string | null;
  created: ClassKeyItem | null;
  copied: string | null;
  onCopy: (code: string) => void;
  onCreate: (event: FormEvent<HTMLFormElement>) => void;
}

/** Форма выдачи ключа, свежий ключ крупным планом и список выданных. */
function ClassKeysBody({
  load,
  name,
  onName,
  busy,
  error,
  notice,
  created,
  copied,
  onCopy,
  onCreate,
}: ClassKeysBodyProps) {
  const noSeats = Boolean(load.license && load.license.seatsLeft <= 0);

  return (
    <>
      <section className="flex flex-col gap-3">
        <LicenseLine license={load.license} />

        <form onSubmit={onCreate} className={CARD}>
          <p className="text-sm font-medium">Новый ключ</p>
          <p className="mt-1 text-xs leading-5 text-muted-foreground">
            Имя увидит преподаватель в списке ключей; ученику оно не показывается.
          </p>
          <div className="mt-3 flex flex-col gap-2 sm:flex-row">
            <label htmlFor="key-name" className="sr-only">
              Имя ученика
            </label>
            <input
              id="key-name"
              value={name}
              onChange={(event) => onName(event.target.value)}
              placeholder="Например, Иванов Илья · ИУ-21"
              maxLength={80}
              required
              className={`${FIELD} sm:flex-1`}
            />
            <Button type="submit" disabled={busy || name.trim().length === 0 || noSeats}>
              <Plus aria-hidden="true" />
              {busy ? "Создаём…" : "Создать ключ"}
            </Button>
          </div>
          {noSeats ? (
            <p className="mt-2 text-xs leading-5 text-destructive">
              Свободных мест не осталось: докупите места или попросите ученика войти по коду
              приглашения класса.
            </p>
          ) : null}
        </form>

        {error ? (
          <p role="alert" className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">
            {error}
          </p>
        ) : null}

        {notice ? (
          <p role="status" className="rounded-lg border border-border/60 bg-muted px-3 py-2 text-sm">
            {notice}
          </p>
        ) : null}

        {created ? (
          <div className="rounded-2xl border border-primary/30 bg-primary/5 p-4">
            <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
              Передайте ученику
            </p>
            <div className="mt-2 flex flex-wrap items-center gap-3">
              <span className="text-sm font-medium">{created.name}</span>
              <span className="font-mono text-lg font-semibold tracking-[0.15em]">{created.code}</span>
              <button
                type="button"
                onClick={() => onCopy(created.code)}
                className="ml-auto inline-flex items-center gap-1 rounded-lg border border-border/60 bg-background px-2 py-1 text-[11px] text-muted-foreground transition-colors hover:text-foreground"
              >
                {copied === created.code ? (
                  <Check className="size-3 text-success" aria-hidden="true" />
                ) : (
                  <Copy className="size-3" aria-hidden="true" />
                )}
                {copied === created.code ? "Скопирован" : "Копировать"}
              </button>
            </div>
            <p className="mt-2 text-xs leading-5 text-muted-foreground">
              Ученик вводит код в профиле → «Активировать» и попадает в класс.
            </p>
          </div>
        ) : null}
      </section>

      <section className="flex flex-col gap-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-lg font-medium">Выданные ключи</h2>
          <span className="text-xs text-muted-foreground">всего: {load.keys.length}</span>
        </div>

        {load.keys.length === 0 ? (
          <p className="rounded-xl border border-dashed border-border/60 p-4 text-sm text-muted-foreground">
            Ключей пока нет. Создайте первый — ученик сможет зайти в класс без кода приглашения.
          </p>
        ) : (
          <ul className="flex flex-col gap-2">
            {load.keys.map((item) => (
              <KeyRow key={item.id} item={item} copied={copied} onCopy={onCopy} />
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
