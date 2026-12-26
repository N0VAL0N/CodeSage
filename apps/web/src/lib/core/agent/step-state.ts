/**
 * Состояние шага агента: что уже сделано, можно ли закрывать шаг и когда
 * останавливать повторы.
 *
 * Раньше это были десять локальных `let` внутри `runAgent`, которые менялись в
 * разных ветках цикла. Здесь переходы собраны в одном месте и покрыты тестами,
 * поэтому правило «текст без действия шаг не закрывает» не теряется при правках
 * раннера.
 */

export class StepState {
  /** Был хотя бы один успешный инструмент или патч в этом шаге. */
  hasAction = false;
  /** Была правка/удаление/проверка — для этапов debug/refactor. */
  hasProductiveAction = false;
  /** Последний вызов инструмента завершился ошибкой. */
  lastToolFailed = false;
  /** Сколько раз уже просили модель перейти к действию. */
  actionRetries = 0;
  /** Сколько раз подряд ответ обрывался по лимиту вывода. */
  truncationRetries = 0;
  /** Прошлый раунд отклонён валидатором как слишком большой файл. */
  lastOversizedCall = false;

  /** Счётчики мутаций: по ним понимаем, актуален ли предпросмотр/снимок. */
  mutationCount = 0;
  commitCount = 0;
  previewCount = 0;
  lastPreviewMutation = -1;
  snapshotCount = 0;
  lastSnapshotMutation = -1;

  /** Успешный патч/действие: шаг можно закрывать. */
  markAction(productive = true): void {
    this.hasAction = true;
    if (productive) this.hasProductiveAction = true;
    this.lastToolFailed = false;
  }

  /** Патч уже применён к VFS: это и действие, и изменение файлов. */
  recordPatchApplied(): void {
    this.mutationCount += 1;
    this.markAction(true);
  }

  /** Изменение файла без патча (create_file/delete_file/терминал). */
  recordProductiveMutation(): void {
    this.mutationCount += 1;
    this.hasProductiveAction = true;
  }

  recordCommit(): void {
    this.commitCount += 1;
    this.hasProductiveAction = true;
  }

  recordPreview(): void {
    this.previewCount += 1;
    this.lastPreviewMutation = this.mutationCount;
    this.hasProductiveAction = true;
  }

  recordSnapshot(): void {
    this.snapshotCount += 1;
    this.lastSnapshotMutation = this.mutationCount;
  }

  previewIsCurrent(): boolean {
    return this.previewCount > 0 && this.lastPreviewMutation === this.mutationCount;
  }

  snapshotIsCurrent(): boolean {
    return this.snapshotCount > 0 && this.lastSnapshotMutation === this.mutationCount;
  }

  /** Ошибка исполнения запрещает закрывать шаг текстом. */
  recordToolOutcome(failed: boolean): void {
    if (failed) {
      this.lastToolFailed = true;
      return;
    }
    this.hasAction = true;
    this.lastToolFailed = false;
  }

  incrementActionRetries(): void {
    this.actionRetries += 1;
  }

  recordTruncation(): number {
    this.truncationRetries += 1;
    return this.truncationRetries;
  }

  resetTruncation(): void {
    this.truncationRetries = 0;
  }

  /** Переход к следующему шагу общего плана. Счётчики мутаций сохраняются. */
  resetStep(): void {
    this.hasAction = false;
    this.hasProductiveAction = false;
    this.lastToolFailed = false;
    this.actionRetries = 0;
    this.truncationRetries = 0;
    this.lastOversizedCall = false;
  }
}
