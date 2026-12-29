import {
  LOOP_STAGNATION_TURNS,
  MAX_LOOP_RECOVERIES,
  MAX_REPEAT_READ_ROUNDS,
  detectStagnation,
  isReDerivedReasoning,
  type LoopKind,
} from './loop-guard';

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
  /**
   * Инструменты, которые в этом шаге отработали без ошибки. По ним раннер
   * проверяет, что названное в микро-плане действие правда выполнено, а не
   * описано текстом «готово».
   */
  succeededTools = new Set<string>();
  /** Сколько раз поток ответа обрывался до финального события. */
  streamInterrupts = 0;

  /** Счётчики мутаций: по ним понимаем, актуален ли предпросмотр/снимок. */
  mutationCount = 0;
  commitCount = 0;
  previewCount = 0;
  lastPreviewMutation = -1;
  snapshotCount = 0;
  lastSnapshotMutation = -1;

  /** Петли и застой: сколько recovery выдали, что думала модель, что вызывала. */
  loopRecoveries = 0;
  reasoningHistory: string[] = [];
  lastLoopReasoning = '';
  previousToolSignature = '';
  repeatedToolRounds = 0;
  /** Сколько раз подряд модель просит уже прочитанный фрагмент. */
  repeatReadRounds = 0;

  /** Успешный патч/действие: шаг можно закрывать. */
  markAction(productive = true): void {
    this.hasAction = true;
    if (productive) {
      this.hasProductiveAction = true;
      this.resetLoops();
    }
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
    this.resetLoops();
  }

  recordCommit(): void {
    this.commitCount += 1;
    this.hasProductiveAction = true;
    this.resetLoops();
  }

  /**
   * Продуктивное действие, не меняющее файлы (публикация в GitHub, git_init):
   * шаг двигается, но предпросмотр остаётся актуальным.
   */
  recordProductiveAction(): void {
    this.hasAction = true;
    this.hasProductiveAction = true;
    this.lastToolFailed = false;
    this.resetLoops();
  }

  /** Инструмент отработал без ошибки: его требование в шаге закрыто. */
  recordToolSuccess(name: string): void {
    this.succeededTools.add(name);
  }

  recordPreview(): void {
    this.previewCount += 1;
    this.lastPreviewMutation = this.mutationCount;
    this.hasProductiveAction = true;
    this.resetLoops();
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

  /**
   * Копит reasoning по ходам и ищет застой/повтор после детекта. Возвращает вид
   * петли, если модель повторяется; решение о recovery принимает раннер.
   */
  observeReasoning(reasoning: string | undefined): LoopKind | null {
    const clean = reasoning?.trim() ?? '';
    if (!clean) return null;

    const rederived =
      Boolean(this.lastLoopReasoning) && isReDerivedReasoning(this.lastLoopReasoning, clean);
    const stagnant = detectStagnation([...this.reasoningHistory, clean]);
    this.reasoningHistory = [...this.reasoningHistory, clean].slice(-LOOP_STAGNATION_TURNS * 2);
    if (rederived) return 're_derived_reasoning';
    if (stagnant) return 'stagnation';
    return null;
  }

  /** После recovery история рассуждений начинается заново с этого хода. */
  rememberReasoning(reasoning: string | undefined, keepHistory = false): void {
    if (!reasoning && keepHistory) return;
    this.reasoningHistory = reasoning ? [reasoning] : [];
  }

  /** Ход, на котором сработал детектор петли: его reasoning считаем «прежним». */
  markLoopReasoning(reasoning: string): void {
    this.lastLoopReasoning = reasoning;
  }

  /** Отпечаток вызовов: true — этот набор уже приходил в прошлом раунде. */
  recordToolSignature(signature: string): boolean {
    if (signature === this.previousToolSignature) {
      this.repeatedToolRounds += 1;
    } else {
      this.repeatedToolRounds = 0;
      this.previousToolSignature = signature;
    }
    return this.repeatedToolRounds >= 1;
  }

  /** Считает recovery после петли: true — лимит исчерпан, шаг пора остановить. */
  recordLoopRecovery(): boolean {
    this.loopRecoveries += 1;
    return this.loopRecoveries > MAX_LOOP_RECOVERIES;
  }

  /** Повтор уже прочитанного фрагмента: true — это уже петля, а не подсказка. */
  recordRepeatRead(): boolean {
    this.repeatReadRounds += 1;
    return this.repeatReadRounds > MAX_REPEAT_READ_ROUNDS;
  }

  /**
   * Продуктивное действие снимает счётчики петель: модель делает шаг вперёд, а
   * не крутится на месте. Без сброса долгий честный прогон останавливался бы на
   * третьей случайной паузе-застое.
   */
  private resetLoops(): void {
    this.loopRecoveries = 0;
    this.repeatReadRounds = 0;
    this.streamInterrupts = 0;
  }

  recordTruncation(): number {
    this.truncationRetries += 1;
    return this.truncationRetries;
  }

  resetTruncation(): void {
    this.truncationRetries = 0;
  }

  /** Поток ответа оборвался до финального события: сколько раз уже просили продолжить. */
  recordStreamInterrupt(): number {
    this.streamInterrupts += 1;
    return this.streamInterrupts;
  }

  /** Переход к следующему шагу общего плана. Счётчики мутаций сохраняются. */
  resetStep(): void {
    this.hasAction = false;
    this.hasProductiveAction = false;
    this.lastToolFailed = false;
    this.actionRetries = 0;
    this.truncationRetries = 0;
    this.lastOversizedCall = false;
    this.succeededTools.clear();
    this.streamInterrupts = 0;
  }
}
