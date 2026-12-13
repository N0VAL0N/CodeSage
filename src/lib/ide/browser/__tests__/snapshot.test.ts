import { describe, it, expect } from 'vitest';
import { summarizeSnapshot } from '../snapshot';
import type { RawDomNode, SnapshotPayload } from '../protocol';

function node(partial: Partial<RawDomNode>): RawDomNode {
  return { depth: 0, ref: 0, tag: 'div', text: '', ...partial };
}

function payload(nodes: RawDomNode[], extra: Partial<SnapshotPayload> = {}): SnapshotPayload {
  return { nodes, total: nodes.length, truncated: false, ...extra };
}

describe('summarizeSnapshot', () => {
  it('раскладывает узлы по глубине и помечает интерактивные', () => {
    const { text } = summarizeSnapshot(
      payload([
        node({ tag: 'body', depth: 0 }),
        node({ tag: 'section', depth: 1, ref: 1 }),
        node({ tag: 'button', depth: 2, ref: 2, text: 'Добавить', interactive: true }),
      ]),
    );

    expect(text.split('\n')).toEqual([
      'body',
      // Ссылка есть у каждого узла: assert и read бьют не только по кнопкам.
      '  [1] section',
      '    ▸ [2] button «Добавить»',
    ]);
  });

  it('показывает атрибуты в фиксированном порядке и не теряет disabled', () => {
    const { text } = summarizeSnapshot(
      payload([
        node({
          ref: 1,
          tag: 'input',
          interactive: true,
          attrs: { value: '3', placeholder: 'Имя', type: 'text', id: 'name', disabled: 'true' },
        }),
      ]),
    );

    expect(text).toBe('▸ [1] input #name type="text" placeholder="Имя" value="3" [disabled]');
  });

  it('обрезает текст по бюджету и говорит, сколько узлов осталось', () => {
    const nodes = Array.from({ length: 50 }, (_, index) =>
      node({ ref: index + 1, tag: 'li', text: `строка ${index}` }),
    );

    const summary = summarizeSnapshot(payload(nodes), 120);

    expect(summary.text.length).toBeLessThanOrEqual(200);
    expect(summary.shown).toBeLessThan(50);
    expect(summary.truncated).toBe(true);
    expect(summary.text).toContain('обрезано');
  });

  it('сообщает об обрезке, даже если скрипт уже не досчитал узлы', () => {
    const summary = summarizeSnapshot(payload([node({ ref: 1, tag: 'p', text: 'привет' })], {
      total: 900,
      truncated: true,
    }));

    expect(summary.truncated).toBe(true);
    expect(summary.text).toContain('из 900');
  });

  it('не падает на пустом снимке', () => {
    expect(summarizeSnapshot({ nodes: [], total: 0, truncated: false }).text).toBe('');
  });

  it('показывает viewport, чтобы агент отличал мобильный снимок от десктопного', () => {
    const summary = summarizeSnapshot(
      payload([node({ ref: 1, tag: 'main', text: 'каталог' })], {
        viewport: { width: 390, height: 844 },
      }),
    );

    expect(summary.text.split('\n')[0]).toBe('viewport: 390×844');
    expect(summary.text).toContain('main «каталог»');
  });
});
