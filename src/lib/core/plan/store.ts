import type Database from 'better-sqlite3';
import type { PlanStep, StepStatus } from '../types';
import { getDb } from './schema';
import { randomUUID } from 'node:crypto';

export class PlanStore {
  private db: Database.Database;

  constructor(dbPath?: string) {
    this.db = getDb(dbPath);
  }

  /**
   * Создаёт новый шаг плана.
   */
  createStep(
    sessionId: string,
    seq: number,
    title: string,
    instruction: string,
    type: 'read' | 'debug' | 'refactor'
  ): PlanStep {
    const id = randomUUID();
    const step: PlanStep = {
      id,
      seq,
      title,
      instruction,
      type,
      status: 'pending',
      result: null,
      tokensUsed: 0,
    };

    const stmt = this.db.prepare(`
      INSERT INTO plan_steps (id, session_id, seq, title, instruction, type, status, result, tokens_used)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    stmt.run(
      step.id,
      sessionId,
      step.seq,
      step.title,
      step.instruction,
      step.type,
      step.status,
      step.result,
      step.tokensUsed
    );

    return step;
  }

  /**
   * Возвращает все шаги для сессии, отсортированные по seq.
   */
  getSteps(sessionId: string): PlanStep[] {
    const stmt = this.db.prepare(`
      SELECT id, seq, title, instruction, type, status, result, tokens_used as tokensUsed
      FROM plan_steps
      WHERE session_id = ?
      ORDER BY seq ASC
    `);

    return stmt.all(sessionId) as PlanStep[];
  }

  /**
   * Возвращает конкретный шаг по ID.
   */
  getStep(id: string): PlanStep | null {
    const stmt = this.db.prepare(`
      SELECT id, seq, title, instruction, type, status, result, tokens_used as tokensUsed
      FROM plan_steps
      WHERE id = ?
    `);
    return (stmt.get(id) as PlanStep) || null;
  }

  /**
   * Обновляет статус и результат шага.
   */
  updateStep(id: string, status: StepStatus, result: string | null = null, tokensUsed: number = 0): void {
    const stmt = this.db.prepare(`
      UPDATE plan_steps
      SET status = ?, result = ?, tokens_used = tokens_used + ?
      WHERE id = ?
    `);
    stmt.run(status, result, tokensUsed, id);
  }

  /**
   * Удаляет все шаги сессии (например, при завершении).
   */
  clearSession(sessionId: string): void {
    const stmt = this.db.prepare(`DELETE FROM plan_steps WHERE session_id = ?`);
    stmt.run(sessionId);
  }

  close(): void {
    this.db.close();
  }
}