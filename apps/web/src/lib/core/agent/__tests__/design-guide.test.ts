import { describe, expect, it } from 'vitest';

import { VISUAL_DESIGN_GUIDE } from '../design-guide';
import { buildSystemInstruction } from '../../profiles/instruction';
import { getProfile } from '../../profiles/registry';

describe('VISUAL_DESIGN_GUIDE', () => {
  it('даёт конкретный рецепт дизайна, а не общие слова', () => {
    expect(VISUAL_DESIGN_GUIDE).toContain('--accent');
    expect(VISUAL_DESIGN_GUIDE).toContain('clamp(2rem, 5vw, 3.75rem)');
    expect(VISUAL_DESIGN_GUIDE).toContain('radial-gradient');
    expect(VISUAL_DESIGN_GUIDE).toContain('repeat(auto-fit, minmax(240px, 1fr))');
    expect(VISUAL_DESIGN_GUIDE).toContain('prefers-reduced-motion');
    expect(VISUAL_DESIGN_GUIDE).toContain('prefers-color-scheme: dark');
  });

  it('ограничивает рецепт визуальными задачами и не толкает агента в вёрстку', () => {
    expect(VISUAL_DESIGN_GUIDE).toContain('ТОЛЬКО для визуальных задач');
    expect(VISUAL_DESIGN_GUIDE).toContain('бот, API, сервер');
    expect(VISUAL_DESIGN_GUIDE).toContain('не добавляй лендинг');
  });

  it('промпт разработки разрешает бэкенд и не держит код только в src/', () => {
    const dev = buildSystemInstruction(getProfile('dev_solo'));
    const teacher = buildSystemInstruction(getProfile('learn_with_teacher'));

    expect(dev).toContain('Ты инженер проекта, а не генератор страниц');
    expect(dev).toContain('bot.js, server.js, requirements.txt, .github/workflows/*.yml');
    expect(dev).toContain('не делай вёрстку и лендинг');
    expect(teacher).not.toContain('Ты инженер проекта');
  });

  it('требует доступность и честные тексты без выдумок', () => {
    expect(VISUAL_DESIGN_GUIDE).toContain('семантические теги');
    expect(VISUAL_DESIGN_GUIDE).toContain('aria-label');
    expect(VISUAL_DESIGN_GUIDE).toContain('без lorem ipsum');
    expect(VISUAL_DESIGN_GUIDE).toContain('без выдуманных цифр');
    expect(VISUAL_DESIGN_GUIDE).toContain('не дублируй CSS инлайн-стилями');
  });

  it('попадает в промпт разработки и не попадает наставнику', () => {
    const dev = buildSystemInstruction(getProfile('dev_solo'));
    const teacher = buildSystemInstruction(getProfile('learn_with_teacher'));

    expect(dev).toContain(VISUAL_DESIGN_GUIDE);
    expect(teacher).not.toContain('Дизайн визуальных задач');
  });

  it('детерминирован: повторный вызов даёт тот же текст', () => {
    expect(buildSystemInstruction(getProfile('dev_solo'))).toBe(
      buildSystemInstruction(getProfile('dev_solo')),
    );
  });
});
