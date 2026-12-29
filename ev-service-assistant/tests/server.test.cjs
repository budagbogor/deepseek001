/* Uji backend: node --test tests/server.test.cjs
   Menjalankan server di port acak tanpa kunci API (tidak memanggil provider sungguhan). */
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const PORT = 18000 + Math.floor(Math.random() * 1000);
let proc;
const base = `http://127.0.0.1:${PORT}`;

before(async () => {
  proc = spawn(process.execPath, [path.join(ROOT, 'server', 'server.js')], {
    env: {
      ...process.env, PORT: String(PORT), HOST: '127.0.0.1',
      OPENAI_API_KEY: '', GEMINI_API_KEY: '', CUSTOM_AI_API_KEY: '', CUSTOM_AI_BASE_URL: '', CUSTOM_AI_MODEL: '',
      DEFAULT_AI_PROVIDER: ''
    },
    stdio: 'ignore'
  });
  for (let i = 0; i < 50; i++) {
    try { await fetch(base + '/api/providers'); return; } catch { await new Promise((r) => setTimeout(r, 100)); }
  }
  throw new Error('server gagal start');
});

after(() => proc && proc.kill());

test('GET / menyajikan index.html dengan CSP', async () => {
  const res = await fetch(base + '/');
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type'), /text\/html/);
  assert.match(res.headers.get('content-security-policy'), /script-src 'self'/);
});

test('file server/ dan tests/ tidak dapat diakses', async () => {
  assert.equal((await fetch(base + '/server/server.js')).status, 404);
  assert.equal((await fetch(base + '/tests/e2e.cjs')).status, 404);
});

test('path traversal diblokir', async () => {
  const res = await fetch(base + '/..%2F..%2Fwindows%2Fwin.ini');
  assert.equal(res.status, 404);
});

test('/api/providers tidak membocorkan kunci', async () => {
  const res = await fetch(base + '/api/providers');
  const body = await res.text();
  assert.equal(res.status, 200);
  assert.ok(!/sk-|apikey|key"/i.test(body));
  const openai = JSON.parse(body).providers.find((p) => p.id === 'openai');
  assert.equal(openai.configured, false);
});

test('/api/providers mencantumkan gemini sebagai default dan custom', async () => {
  const body = JSON.parse(await (await fetch(base + '/api/providers')).text());
  assert.equal(body.default, 'gemini');
  const ids = body.providers.map((p) => p.id);
  assert.ok(ids.includes('gemini') && ids.includes('custom'));
  const gemini = body.providers.find((p) => p.id === 'gemini');
  assert.equal(gemini.model, 'gemini-3.8-flash');
  assert.equal(body.providers.find((p) => p.id === 'custom').configured, false);
});

test('/api/chat provider custom 503 jika base URL atau kunci belum diatur', async () => {
  const res = await fetch(base + '/api/chat', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ provider: 'custom', message: 'halo' })
  });
  assert.equal(res.status, 503);
});

test('/api/chat menolak pesan kosong', async () => {
  const res = await fetch(base + '/api/chat', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ provider: 'openai', message: '   ' })
  });
  assert.equal(res.status, 400);
});

test('/api/chat menolak provider tidak dikenal', async () => {
  const res = await fetch(base + '/api/chat', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ provider: 'xxx', message: 'halo' })
  });
  assert.equal(res.status, 400);
});

test('/api/chat mengembalikan 503 jika kunci belum diatur', async () => {
  const res = await fetch(base + '/api/chat', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ provider: 'openai', message: 'halo' })
  });
  assert.equal(res.status, 503);
});

test('/api/chat menolak body JSON null tanpa crash', async () => {
  const res = await fetch(base + '/api/chat', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: 'null'
  });
  assert.equal(res.status, 400);
  const still = await fetch(base + '/api/providers');
  assert.equal(still.status, 200);
});

test('/api/chat menolak nama provider prototipe (constructor)', async () => {
  const res = await fetch(base + '/api/chat', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ provider: 'constructor', message: 'halo' })
  });
  assert.equal(res.status, 400);
});

test('/api/chat menolak JSON rusak', async () => {
  const res = await fetch(base + '/api/chat', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{bad'
  });
  assert.equal(res.status, 400);
});
