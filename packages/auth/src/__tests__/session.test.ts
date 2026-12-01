import { createTrustedDevice, guardedSession, localStorageSession } from '..';
import { memoryKv } from './fakeApi';

const mem = () => { let v: string | null = null; return { get: async () => v, set: async (t: string) => { v = t; }, clear: async () => { v = null; } }; };

test('clearIfCurrent clears only the token it was asked about, at the generation it saw', async () => {
  const s = guardedSession(mem());
  await s.set('a'); const g = s.generation();
  expect(await s.clearIfCurrent('b', g)).toBe(false);          // a different token: kept
  expect(await s.get()).toBe('a');
  const g2 = s.generation();
  await s.set('c');                                               // a newer sign-in happened
  expect(await s.clearIfCurrent('c', g2)).toBe(false);          // a late 401 from before it cannot sign it out
  expect(await s.get()).toBe('c');
  const g3 = s.generation();
  expect(await s.clearIfCurrent('c', g3)).toBe(g3 + 1);
  expect(await s.get()).toBeNull();
});

test('web storage that throws behaves as signed out', async () => {
  const broken = { getItem: () => { throw new Error('denied'); }, setItem: () => { throw new Error('denied'); }, removeItem: () => { throw new Error('denied'); } };
  const s = localStorageSession('k', broken);
  await expect(s.set('t')).resolves.toBeUndefined();
  await expect(s.get()).resolves.toBeNull();
});

test('the trusted device token is cached and forgotten', async () => {
  const kv = memoryKv(); const td = createTrustedDevice(kv);
  expect(await td.get()).toBeNull();
  await td.remember('dev-1');
  expect(kv.data.get('tf:trusted-device')).toBe('dev-1');
  await td.forget();
  expect(await td.get()).toBeNull();
});
