import { describe, expect, it } from 'vitest';

import { buildSystemInstruction } from '../instruction';
import { withAssignmentPolicy } from '../assignment';
import { isAgentAvailable, isTutorOnlyContext } from '../access';
import { getProfile } from '../registry';

const assignment = {
  id: 'a1',
  title: 'Починить корзину',
  allowCreateFiles: false,
  allowedPaths: ['src/App.tsx', 'src/cart.ts'],
};

describe('режим задания', () => {
  it('сужает инструменты и убирает терминал/коммиты', () => {
    const profile = withAssignmentPolicy(getProfile('dev_solo'), assignment);

    expect(profile.tools).toContain('read_file');
    expect(profile.tools).toContain('find_symbol');
    expect(profile.tools).not.toContain('create_file');
    expect(profile.tools).not.toContain('run_terminal_command');
    expect(profile.tools).not.toContain('git_commit');
    expect(profile.tools).not.toContain('git_init');
  });

  it('create_file возвращается только с разрешения преподавателя', () => {
    const allowed = withAssignmentPolicy(getProfile('dev_solo'), {
      ...assignment,
      allowCreateFiles: true,
    });
    const forbidden = withAssignmentPolicy(getProfile('dev_solo'), assignment);

    expect(allowed.tools).toContain('create_file');
    expect(allowed.tools).toContain('append_file');
    // Без разрешения на новые файлы append_file тоже недоступен: он пишет в файл.
    expect(forbidden.tools).not.toContain('create_file');
    expect(forbidden.tools).not.toContain('append_file');
  });

  it('правила задания стабильны и попадают в промпт', () => {
    const profile = withAssignmentPolicy(getProfile('dev_solo'), assignment);
    const instruction = buildSystemInstruction(profile);

    expect(instruction).toContain('Починить корзину');
    expect(instruction).toContain('src/App.tsx');
    expect(instruction).toContain('Создавать новые файлы запрещено');
    expect(buildSystemInstruction(profile)).toBe(instruction);
  });

  it('учебный контур остаётся с предложением правок, а не автоприменением', () => {
    const profile = withAssignmentPolicy(getProfile('learn_with_teacher'), {
      ...assignment,
      allowCreateFiles: true,
    });

    // create_file в базовом контуре нет: разрешение преподавателя не отменяет
    // правило «код пишет студент», а только снимает запрет там, где он был.
    expect(profile.tools).not.toContain('create_file');
    expect(profile.fileAccess).toBe('suggest');
  });
});

describe('доступность агента', () => {
  it('в учебном контуре и режиме задания агент выключен', () => {
    expect(isTutorOnlyContext({ contour: 'learn_with_teacher' })).toBe(true);
    expect(isTutorOnlyContext({ contour: 'dev_solo', assignment: true })).toBe(true);
    expect(isTutorOnlyContext({ contour: 'dev_solo', assignmentId: 'a1' })).toBe(true);
    expect(isAgentAvailable({ contour: 'dev_solo', assignment: false })).toBe(true);
    expect(isAgentAvailable({ contour: 'dev_solo' })).toBe(true);
    expect(isAgentAvailable({ contour: 'learn_with_teacher' })).toBe(false);
  });
});
