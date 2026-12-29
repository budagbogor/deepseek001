/* Uji integrasi Neon: node --test tests/neon.test.cjs
   Menjalankan server sungguhan (membaca .env.local) dan menguji Postgres, Neon Auth, dan Neon Functions. */
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const path = require('node:path');
const fs = require('node:fs');

const ROOT = path.join(__dirname, '..');
const PORT = 19000 + Math.floor(Math.random() * 1000);
const base = `http://127.0.0.1:${PORT}`;
const hasEnv = fs.existsSync(path.join(ROOT, '.env.local'));
let proc;

before(async () => {
  if (!hasEnv) return;
  proc = spawn(process.execPath, [path.join(ROOT, 'server', 'server.js')], {
    env: { ...process.env, PORT: String(PORT), HOST: '127.0.0.1' },
    stdio: 'ignore'
  });
  for (let i = 0; i < 50; i++) {
    try { await fetch(base + '/api/providers'); return; } catch { await new Promise((r) => setTimeout(r, 100)); }
  }
  throw new Error('server gagal start');
});

after(() => proc && proc.kill());

test('GET /api/health terhubung ke Neon Postgres', { skip: !hasEnv && '.env.local tidak ada' }, async () => {
  const res = await fetch(base + '/api/health');
  const body = await res.json();
  assert.equal(res.status, 200);
  assert.equal(body.ok, true);
  assert.equal(body.database, 'neon');
});

test('GET /api/me tanpa token ditolak 401', { skip: !hasEnv && '.env.local tidak ada' }, async () => {
  assert.equal((await fetch(base + '/api/me')).status, 401);
});

test('GET /api/me dengan token palsu ditolak 401', { skip: !hasEnv && '.env.local tidak ada' }, async () => {
  const res = await fetch(base + '/api/me', { headers: { Authorization: 'Bearer abc.def.ghi' } });
  assert.equal(res.status, 401);
});

test('GET /api/functions/hello memanggil Neon Function', { skip: !hasEnv && '.env.local tidak ada' }, async () => {
  const res = await fetch(base + '/api/functions/hello');
  const body = await res.json();
  assert.equal(res.status, 200);
  assert.equal(body.ok, true);
  assert.equal(body.message, 'Hello from Neon Functions');
});
