import { describe, it, expect, vi } from 'vitest';
import { createMemoryKv, createUpstashKv } from '../kv';

describe('createMemoryKv', () => {
  it('складывает и отдаёт значения, удаляет по ключу', async () => {
    const kv = createMemoryKv();

    await kv.set('a', 'hello');
    expect(await kv.get('a')).toBe('hello');

    await kv.del('a');
    expect(await kv.get('a')).toBeNull();
  });

  it('держит список в хронологическом порядке и режет его по max', async () => {
    const kv = createMemoryKv();
    const options = { max: 3, ttlSec: 60 };

    await kv.push('list', ['1', '2'], options);
    await kv.push('list', ['3', '4'], options);

    // Старые вытесняются, новые остаются в конце — как LRANGE + reverse в Redis.
    expect(await kv.range('list')).toEqual(['2', '3', '4']);
    expect(await kv.range('list', 2)).toEqual(['3', '4']);
  });

  it('забывает значение по истечении TTL', async () => {
    let now = 1_000;
    const kv = createMemoryKv(() => now);

    await kv.set('ttl', 'value', 10);
    expect(await kv.get('ttl')).toBe('value');

    now += 10_001;
    expect(await kv.get('ttl')).toBeNull();
  });

  it('не создаёт список на пустом push', async () => {
    const kv = createMemoryKv();

    await kv.push('empty', [], { max: 5, ttlSec: 60 });
    expect(await kv.range('empty')).toEqual([]);
  });

  it('атомарно увеличивает счётчик и уважает TTL', async () => {
    let now = 1_000;
    const kv = createMemoryKv(() => now);

    expect(await kv.incr('counter', 2, 10)).toBe(2);
    expect(await kv.incr('counter', 3, 10)).toBe(5);
    expect(await kv.get('counter')).toBe('5');

    now += 10_001;
    expect(await kv.incr('counter', 1, 10)).toBe(1);
  });
});

describe('createUpstashKv', () => {
  function fakeFetch(replies: unknown[]) {
    const calls: Array<{ url: string; body: unknown; headers: Record<string, string> }> = [];

    const fetchImpl = vi.fn(async (url: string, init: RequestInit) => {
      calls.push({
        url,
        body: JSON.parse(String(init.body)),
        headers: init.headers as Record<string, string>,
      });

      const reply = replies.shift();
      return {
        ok: true,
        status: 200,
        json: async () => reply,
      } as Response;
    }) as unknown as typeof fetch;

    return { fetchImpl, calls };
  }

  it('отправляет команды REST-ом и разворачивает LRANGE в хронологию', async () => {
    const { fetchImpl, calls } = fakeFetch([{ result: ['новое', 'старое'] }]);
    const kv = createUpstashKv({ url: 'https://kv.example.com/', token: 'secret', fetchImpl });

    expect(await kv.range('chat', 2)).toEqual(['старое', 'новое']);

    expect(calls[0].url).toBe('https://kv.example.com/');
    expect(calls[0].body).toEqual(['LRANGE', 'chat', '0', '1']);
    expect(calls[0].headers.Authorization).toBe('Bearer secret');
  });

  it('пишет список одним pipeline: LPUSH + LTRIM + EXPIRE', async () => {
    const { fetchImpl, calls } = fakeFetch([[{ result: 2 }, { result: 'OK' }, { result: 1 }]]);
    const kv = createUpstashKv({ url: 'https://kv.example.com', token: 'secret', fetchImpl });

    await kv.push('chat', ['a', 'b'], { max: 10, ttlSec: 60 });

    expect(calls[0].url).toBe('https://kv.example.com/pipeline');
    expect(calls[0].body).toEqual([
      ['LPUSH', 'chat', 'a', 'b'],
      ['LTRIM', 'chat', '0', '9'],
      ['EXPIRE', 'chat', '60'],
    ]);
  });

  it('прокидывает TTL в SET', async () => {
    const { fetchImpl, calls } = fakeFetch([{ result: 'OK' }]);
    const kv = createUpstashKv({ url: 'https://kv.example.com', token: 'secret', fetchImpl });

    await kv.set('key', 'value', 100);
    expect(calls[0].body).toEqual(['SET', 'key', 'value', 'EX', '100']);
  });

  it('делает INCRBY и EXPIRE одним pipeline и возвращает новое значение', async () => {
    const { fetchImpl, calls } = fakeFetch([[{ result: 4 }, { result: 1 }]]);
    const kv = createUpstashKv({ url: 'https://kv.example.com', token: 'secret', fetchImpl });

    expect(await kv.incr('counter', 2, 60)).toBe(4);
    expect(calls[0].url).toBe('https://kv.example.com/pipeline');
    expect(calls[0].body).toEqual([
      ['INCRBY', 'counter', '2'],
      ['EXPIRE', 'counter', '60'],
    ]);
  });

  it('бросает ошибку, если Redis ответил ошибкой', async () => {
    const { fetchImpl } = fakeFetch([{ error: 'WRONGTYPE' }]);
    const kv = createUpstashKv({ url: 'https://kv.example.com', token: 'secret', fetchImpl });

    await expect(kv.get('key')).rejects.toThrow(/WRONGTYPE/);
  });

  it('бросает ошибку на не-200 ответ', async () => {
    const fetchImpl = vi.fn(async () => ({ ok: false, status: 401, json: async () => ({}) })) as unknown as typeof fetch;
    const kv = createUpstashKv({ url: 'https://kv.example.com', token: 'bad', fetchImpl });

    await expect(kv.get('key')).rejects.toThrow(/HTTP 401/);
  });
});
