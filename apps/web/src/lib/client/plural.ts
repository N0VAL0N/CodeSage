/**
 * Русская грамматика для счётчиков в интерфейсе.
 *
 * «2 файл(ов)» и «5 изменений» читаются как машинный перевод, поэтому склонение
 * живёт в одном месте и покрывается тестом.
 */

export type PluralForms = readonly [one: string, few: string, many: string];

function pickForm(count: number, forms: PluralForms): string {
  const abs = Math.abs(Math.trunc(count)) % 100;
  const last = abs % 10;

  if (abs > 10 && abs < 20) return forms[2];
  if (last === 1) return forms[0];
  if (last >= 2 && last <= 4) return forms[1];
  return forms[2];
}

export function pluralRu(count: number, forms: PluralForms): string {
  return `${count} ${pickForm(count, forms)}`;
}

const FILE_FORMS: PluralForms = ['файл', 'файла', 'файлов'];
const CHANGE_FORMS: PluralForms = ['изменение', 'изменения', 'изменений'];
const COMMIT_FORMS: PluralForms = ['коммит', 'коммита', 'коммитов'];

export function filesLabel(count: number): string {
  return pluralRu(count, FILE_FORMS);
}

export function changesLabel(count: number): string {
  return pluralRu(count, CHANGE_FORMS);
}

export function commitsLabel(count: number): string {
  return pluralRu(count, COMMIT_FORMS);
}
