/**
 * Публичная поверхность профилей контуров.
 *
 * Модуль клиентский и серверный одновременно: он не читает env и не тянет
 * `src/lib/server/*`, поэтому его можно импортировать в `"use client"`-коде.
 */

export {
  ALL_TOOL_NAMES,
  CONTOUR_IDS,
  type AgentToolName,
  type ContourId,
  type FileAccess,
  type ProfilePolicy,
} from './types';

export {
  CONTOURS,
  DEFAULT_CONTOUR,
  filterTools,
  getProfile,
  isContourId,
  isToolAllowed,
  resolveAutonomous,
  supportsAutonomy,
} from './registry';

export {
  buildSystemInstruction,
  buildSystemMessages,
  enforceSystemMessages,
  type SystemInstructionOptions,
} from './instruction';

export { withAssignmentPolicy, type AssignmentPolicy } from './assignment';

export {
  TUTOR_ONLY_MESSAGE,
  isAgentAvailable,
  isTutorOnlyContext,
  type TutorOnlyContext,
} from './access';
