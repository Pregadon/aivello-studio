import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { RateLimiter } from '../src/rate-limit.ts';
import { MemoryStore } from '../src/store.ts';
import { Person, startServer } from './helpers.ts';

const webDir = fileURLToPath(new URL('../web/', import.meta.url));

test('відро з токенами відновлюється з часом', () => {
  let now = 0;
  const rl = new RateLimiter({ burst: 2, perMinute: 60 }, () => now);
  assert.equal(rl.take('a'), true);
  assert.equal(rl.take('a'), true);
  assert.equal(rl.take('a'), false);
  assert.equal(rl.take('b'), true);
  now += 1000;
  assert.equal(rl.take('a'), true);
});

test('реєстрації обмежено, вебхук ні', async (t) => {
  const s = await startServer(new MemoryStore(), { http: { registerLimit: { burst: 1, perMinute: 1 } } });
  t.after(s.close);
  assert.equal((await s.call('POST', '/v1/embassies', new Person('ira').register())).status, 201);
  const second = await s.call('POST', '/v1/embassies', new Person('ivan').register());
  assert.equal(second.status, 429);
  assert.equal((await s.webhook({ id: 'evt_x', type: 'ping', data: { object: {} } })).status, 200);
});

test('сервер віддає вебзастосунок з CSP і не пускає за межі теки', async (t) => {
  const s = await startServer(new MemoryStore(), { http: { webDir } });
  t.after(s.close);
  const base = s.base;
  const home = await fetch(base + '/');
  assert.equal(home.status, 200);
  assert.match(home.headers.get('content-security-policy') ?? '', /default-src 'self'/);
  assert.match(await home.text(), /<!doctype html>/i);
  assert.equal((await fetch(base + '/..%2Fpackage.json')).status, 404);
  assert.equal((await fetch(base + '/package.json')).status, 404);
  assert.equal((await fetch(base + '/healthz')).status, 200);
});
