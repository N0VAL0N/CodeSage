import { describe, it, expect, beforeEach } from 'vitest';
import {
  checkRateLimit,
  getClientKey,
  isSameOrigin,
  resetRateLimits,
} from '../rate-limit';

beforeEach(() => {
  resetRateLimits();
});

describe('checkRateLimit', () => {
  it('пропускает до лимита и блокирует следующий запрос', () => {
    const now = 1_000_000;
    const options = { limit: 3, windowMs: 60_000, now };

    expect(checkRateLimit('1.1.1.1', options).ok).toBe(true);
    expect(checkRateLimit('1.1.1.1', options).ok).toBe(true);
    expect(checkRateLimit('1.1.1.1', options).remaining).toBe(0);

    const blocked = checkRateLimit('1.1.1.1', options);
    expect(blocked.ok).toBe(false);
    expect(blocked.retryAfterSec).toBeGreaterThan(0);
  });

  it('считает окно скользящим: после окна запросы снова проходят', () => {
    const options = { limit: 1, windowMs: 60_000, now: 5_000 };

    expect(checkRateLimit('2.2.2.2', options).ok).toBe(true);
    expect(checkRateLimit('2.2.2.2', options).ok).toBe(false);
    expect(checkRateLimit('2.2.2.2', { ...options, now: 65_001 }).ok).toBe(true);
  });

  it('держит лимиты по разным ключам независимо', () => {
    const options = { limit: 1, windowMs: 60_000, now: 1 };

    expect(checkRateLimit('3.3.3.3', options).ok).toBe(true);
    expect(checkRateLimit('4.4.4.4', options).ok).toBe(true);
  });
});

describe('getClientKey', () => {
  it('берёт первый адрес из x-forwarded-for', () => {
    const req = new Request('http://localhost/api/agent/chat', {
      headers: { 'x-forwarded-for': '9.9.9.9, 10.0.0.1' },
    });

    expect(getClientKey(req)).toBe('9.9.9.9');
  });

  it('падает на x-real-ip и unknown', () => {
    const withRealIp = new Request('http://localhost/api/agent/chat', {
      headers: { 'x-real-ip': '8.8.8.8' },
    });
    const empty = new Request('http://localhost/api/agent/chat');

    expect(getClientKey(withRealIp)).toBe('8.8.8.8');
    expect(getClientKey(empty)).toBe('unknown');
  });
});

describe('isSameOrigin', () => {
  it('пропускает запрос со своего хоста', () => {
    const req = new Request('http://localhost:3000/api/agent/chat', {
      method: 'POST',
      headers: { host: 'localhost:3000', origin: 'http://localhost:3000' },
    });

    expect(isSameOrigin(req)).toBe(true);
  });

  it('блокирует чужой origin и битый URL', () => {
    const foreign = new Request('http://localhost:3000/api/agent/chat', {
      method: 'POST',
      headers: { host: 'localhost:3000', origin: 'https://evil.example' },
    });
    const broken = new Request('http://localhost:3000/api/agent/chat', {
      method: 'POST',
      headers: { host: 'localhost:3000', referer: 'not-a-url' },
    });

    expect(isSameOrigin(foreign)).toBe(false);
    expect(isSameOrigin(broken)).toBe(false);
  });

  it('пропускает запросы без Origin и Referer (скрипты, серверные вызовы)', () => {
    const req = new Request('http://localhost:3000/api/agent/chat', {
      method: 'POST',
      headers: { host: 'localhost:3000' },
    });

    expect(isSameOrigin(req)).toBe(true);
  });

  it('закрывает доступ, если host не передан', () => {
    const req = new Request('http://localhost:3000/api/agent/chat', { method: 'POST' });
    expect(isSameOrigin(req)).toBe(false);
  });
});
