// Tests for the main flows: auth, creating links, redirects and logout.
// Run with `npm test` (or `node --test` inside the image). No extra packages.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// Configure before the app is imported: it reads env and opens the DB on load.
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'shortener-test-'));
Object.assign(process.env, {
  DATA_DIR: dataDir,
  BASE_URL: 'https://s.example.test',
  API_KEY: 'test-key',
  GOOGLE_CLIENT_ID: 'test-client',
  GOOGLE_CLIENT_SECRET: 'test-secret',
  GOOGLE_ALLOWED_DOMAIN: 'pfadis.ch',
  SESSION_SECRET: 'test-session-secret',
});

const { default: app } = await import('./index.js');
const { default: jwt } = await import('jsonwebtoken');

let server;
let base;

before(async () => {
  server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});

after(() => {
  server.close();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

const KEY = { Authorization: 'Bearer test-key' };

function create(body, headers = KEY) {
  return fetch(`${base}/api/links`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });
}

test('managing links needs auth', async () => {
  assert.equal((await fetch(`${base}/api/links`)).status, 401);
  assert.equal((await fetch(`${base}/api/links`, { headers: { Authorization: 'Bearer wrong' } })).status, 401);
  assert.equal((await create({ url: 'https://pfadis.ch' }, {})).status, 401);
  assert.equal((await fetch(`${base}/api/links/x`, { method: 'DELETE' })).status, 401);
  assert.equal((await fetch(`${base}/api/links`, { headers: KEY })).status, 200);
});

test('session reports a valid API key as signed in', async () => {
  const anon = await (await fetch(`${base}/api/session`)).json();
  assert.equal(anon.authenticated, false);
  const keyed = await (await fetch(`${base}/api/session`, { headers: KEY })).json();
  assert.equal(keyed.authenticated, true);
  assert.equal(keyed.method, 'key');
});

test('creates a link, stores the code lowercase and redirects case-insensitively', async () => {
  const res = await create({ url: 'https://pfadis.ch/lager', code: 'Lager2027' });
  assert.equal(res.status, 201);
  const link = await res.json();
  assert.equal(link.code, 'lager2027');
  assert.equal(link.shortUrl, 'https://s.example.test/lager2027');

  for (const typed of ['lager2027', 'LAGER2027']) {
    const r = await fetch(`${base}/${typed}`, { redirect: 'manual' });
    assert.equal(r.status, 302);
    assert.equal(r.headers.get('location'), 'https://pfadis.ch/lager');
  }
});

test('only real visits count, not HEAD requests from link previews', async () => {
  await create({ url: 'https://pfadis.ch', code: 'visits' });
  await fetch(`${base}/visits`, { method: 'HEAD', redirect: 'manual' });
  await fetch(`${base}/visits`, { redirect: 'manual' });
  const rows = await (await fetch(`${base}/api/links`, { headers: KEY })).json();
  assert.equal(rows.find((r) => r.code === 'visits').clicks, 1);
});

test('rejects bad input with 4xx, never a crash', async () => {
  assert.equal((await create({ url: 'javascript:alert(1)' })).status, 400);
  assert.equal((await create({ url: 'not a url' })).status, 400);
  assert.equal((await create({ url: 'https://pfadis.ch', code: 'a b' })).status, 400);
  assert.equal((await create({ url: 'https://pfadis.ch', code: 'API' })).status, 400);
  assert.equal((await create({ url: 'https://pfadis.ch', code: 12345 })).status, 201);
  assert.equal((await create({ url: ['https://pfadis.ch'] })).status, 400);
});

test('a taken code gives 409, whatever its case', async () => {
  assert.equal((await create({ url: 'https://pfadis.ch', code: 'taken' })).status, 201);
  assert.equal((await create({ url: 'https://pfadis.ch', code: 'TAKEN' })).status, 409);
});

test('two requests for the same code at once: one wins, the other gets 409', async () => {
  const results = await Promise.all([
    create({ url: 'https://pfadis.ch/a', code: 'race' }),
    create({ url: 'https://pfadis.ch/b', code: 'race' }),
  ]);
  assert.deepEqual(results.map((r) => r.status).sort(), [201, 409]);
});

test('deletes a link', async () => {
  await create({ url: 'https://pfadis.ch', code: 'gone' });
  assert.equal((await fetch(`${base}/api/links/gone`, { method: 'DELETE', headers: KEY })).status, 204);
  assert.equal((await fetch(`${base}/gone`, { redirect: 'manual' })).status, 404);
});

test('logout revokes the session token', async () => {
  const token = jwt.sign({ email: 'leiter@pfadis.ch' }, 'test-session-secret', {
    expiresIn: 3600,
    jwtid: 'test-jti',
  });
  const cookie = { Cookie: `pfadis_session=${token}` };

  assert.equal((await fetch(`${base}/api/links`, { headers: cookie })).status, 200);
  assert.equal((await fetch(`${base}/auth/logout`, { method: 'POST', headers: cookie })).status, 204);
  assert.equal((await fetch(`${base}/api/links`, { headers: cookie })).status, 401);
});

test('tokens without a jti (from before revocation) are refused', async () => {
  const old = jwt.sign({ email: 'leiter@pfadis.ch' }, 'test-session-secret', { expiresIn: 3600 });
  assert.equal((await fetch(`${base}/api/links`, { headers: { Cookie: `pfadis_session=${old}` } })).status, 401);
});

test('index.html points at content-hashed assets', async () => {
  const html = await (await fetch(`${base}/`)).text();
  assert.match(html, /href="style\.css\?v=[0-9a-f]{10}"/);
  assert.match(html, /src="app\.js\?v=[0-9a-f]{10}"/);
});

test('sends security headers', async () => {
  const res = await fetch(`${base}/`);
  assert.match(res.headers.get('content-security-policy'), /frame-ancestors 'none'/);
  assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(res.headers.get('x-powered-by'), null);
});
