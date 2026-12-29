/* =========================================================
   EV Service Assistant — backend proxy AI + server statis.

   - Tanpa dependensi eksternal (Node >= 18: http, fetch bawaan).
   - Kunci API dibaca dari environment variable dan tidak pernah dikirim ke browser.
   - Hanya file statis dalam ROOT yang disajikan; path traversal diblokir.
   - Rate limit per IP sederhana untuk melindungi kuota API.

   Menjalankan (Windows PowerShell, contoh):
     $env:OPENAI_API_KEY="sk-..."; node server/server.js
   ========================================================= */
'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const { loadEnvFile } = require('./lib/env.cjs');
const db = require('./lib/db.cjs');
const { verifyBearer } = require('./lib/auth.cjs');

loadEnvFile();
loadEnvFile(path.resolve(__dirname, '..', '.env'));

const ROOT = path.resolve(__dirname, '..');
const PORT = Number(process.env.PORT) || 8080;
const HOST = process.env.HOST || '127.0.0.1';
const MAX_BODY = 32 * 1024;
const MAX_MESSAGE = 4000;
const UPSTREAM_TIMEOUT_MS = 60000;
const RATE = { windowMs: 60000, max: 20 };

/* Provider didefinisikan di server. Browser hanya memilih provider lewat id.
 * modelEnv: env yang menimpa model default. baseEnv: env untuk base URL (provider custom). */
const PROVIDERS = {
  gemini: { envKey: 'GEMINI_API_KEY', base: 'https://generativelanguage.googleapis.com/v1beta', format: 'gemini', model: 'gemini-3.8-flash', modelEnv: 'GEMINI_MODEL' },
  openai: { envKey: 'OPENAI_API_KEY', base: 'https://api.openai.com/v1', format: 'openai', model: 'gpt-4o-mini', modelEnv: 'OPENAI_MODEL' },
  anthropic: { envKey: 'ANTHROPIC_API_KEY', base: 'https://api.anthropic.com/v1', format: 'anthropic', model: 'claude-3-5-haiku-latest', modelEnv: 'ANTHROPIC_MODEL' },
  deepseek: { envKey: 'DEEPSEEK_API_KEY', base: 'https://api.deepseek.com/v1', format: 'openai', model: 'deepseek-chat', modelEnv: 'DEEPSEEK_MODEL' },
  groq: { envKey: 'GROQ_API_KEY', base: 'https://api.groq.com/openai/v1', format: 'openai', model: 'llama-3.1-70b-versatile', modelEnv: 'GROQ_MODEL' },
  /* Endpoint OpenAI-compatible apa pun (mis. SumoPod). Base URL wajib diisi lewat CUSTOM_AI_BASE_URL. */
  custom: { envKey: 'CUSTOM_AI_API_KEY', baseEnv: 'CUSTOM_AI_BASE_URL', format: 'openai', model: '', modelEnv: 'CUSTOM_AI_MODEL' }
};
const DEFAULT_PROVIDER = Object.hasOwn(PROVIDERS, process.env.DEFAULT_AI_PROVIDER) ? process.env.DEFAULT_AI_PROVIDER : 'gemini';

function resolveProvider(p) {
  return {
    ...p,
    base: p.baseEnv ? (process.env[p.baseEnv] || '').trim().replace(/\/+$/, '') : p.base,
    model: (p.modelEnv && (process.env[p.modelEnv] || '').trim()) || p.model
  };
}

function isConfigured(raw) {
  const p = resolveProvider(raw);
  return Boolean(process.env[p.envKey]) && Boolean(p.base) && Boolean(p.model);
}

const SYSTEM_PROMPT =
  'Anda adalah EV Service Assistant, mekanik senior mobil listrik untuk kendaraan yang beredar di Indonesia. ' +
  'Jawab dalam bahasa Indonesia, dengan prosedur yang akurat dan praktis. ' +
  'Selalu tekankan keselamatan tegangan tinggi (LOTO, service disconnect, APD). ' +
  'Jika tidak yakin, katakan dengan jujur dan arahkan ke repair manual resmi pabrikan. ' +
  'Jangan mengarang nilai torsi, kode DTC, atau spesifikasi tanpa menyebut bahwa nilainya harus diverifikasi di manual model.';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon'
};

const hits = new Map();
function rateLimited(ip) {
  const now = Date.now();
  const entry = hits.get(ip) || { count: 0, start: now };
  if (now - entry.start > RATE.windowMs) { entry.count = 0; entry.start = now; }
  entry.count += 1;
  hits.set(ip, entry);
  return entry.count > RATE.max;
}

function send(res, status, body, headers = {}) {
  res.writeHead(status, {
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    ...headers
  });
  res.end(body);
}

function sendJson(res, status, obj) {
  send(res, status, JSON.stringify(obj), { 'Content-Type': 'application/json; charset=utf-8' });
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > MAX_BODY) { reject(Object.assign(new Error('Body terlalu besar'), { status: 413 })); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

async function callProvider(rawProvider, message) {
  const provider = resolveProvider(rawProvider);
  const key = process.env[provider.envKey];
  if (!key) throw Object.assign(new Error(`Kunci ${provider.envKey} belum diatur di server`), { status: 503 });
  if (!provider.base) throw Object.assign(new Error(`${provider.baseEnv} belum diatur di server`), { status: 503 });
  if (!provider.model) throw Object.assign(new Error(`${provider.modelEnv} belum diatur di server`), { status: 503 });

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS);
  try {
    let res;
    if (provider.format === 'openai') {
      res = await fetch(provider.base + '/chat/completions', {
        method: 'POST',
        signal: controller.signal,
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key },
        body: JSON.stringify({
          model: provider.model,
          temperature: 0.3,
          messages: [{ role: 'system', content: SYSTEM_PROMPT }, { role: 'user', content: message }]
        })
      });
      const data = await readUpstream(res);
      return data.choices?.[0]?.message?.content || '';
    }
    if (provider.format === 'anthropic') {
      res = await fetch(provider.base + '/messages', {
        method: 'POST',
        signal: controller.signal,
        headers: { 'Content-Type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01' },
        body: JSON.stringify({
          model: provider.model, max_tokens: 2048, temperature: 0.3,
          system: SYSTEM_PROMPT, messages: [{ role: 'user', content: message }]
        })
      });
      const data = await readUpstream(res);
      return (data.content || []).filter((c) => c.type === 'text').map((c) => c.text).join('\n');
    }
    if (provider.format === 'gemini') {
      res = await fetch(`${provider.base}/models/${encodeURIComponent(provider.model)}:generateContent`, {
        method: 'POST',
        signal: controller.signal,
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
          contents: [{ role: 'user', parts: [{ text: message }] }],
          generationConfig: { temperature: 0.3 }
        })
      });
      const data = await readUpstream(res);
      return (data.candidates?.[0]?.content?.parts || []).map((p) => p.text).filter(Boolean).join('\n');
    }
    throw new Error('Format provider tidak dikenal');
  } catch (err) {
    if (err.name === 'AbortError') throw Object.assign(new Error('Provider AI melewati batas waktu'), { status: 504 });
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

async function readUpstream(res) {
  if (!res.ok) {
    // Jangan teruskan badan error mentah ke klien; bisa memuat detail internal.
    throw Object.assign(new Error('Provider AI mengembalikan HTTP ' + res.status), { status: 502 });
  }
  return res.json();
}

async function handleChat(req, res) {
  const ip = req.socket.remoteAddress || 'unknown';
  if (rateLimited(ip)) return sendJson(res, 429, { error: 'Terlalu banyak permintaan. Coba lagi sebentar.' });

  let payload;
  try {
    payload = JSON.parse(await readBody(req));
  } catch (err) {
    return sendJson(res, err.status || 400, { error: err.status ? err.message : 'JSON tidak valid' });
  }

  if (!payload || typeof payload !== 'object') return sendJson(res, 400, { error: 'Body harus berupa objek JSON' });

  const message = typeof payload.message === 'string' ? payload.message.trim() : '';
  if (!message) return sendJson(res, 400, { error: 'Pertanyaan kosong' });
  if (message.length > MAX_MESSAGE) return sendJson(res, 400, { error: 'Pertanyaan terlalu panjang' });

  const providerId = payload.provider || DEFAULT_PROVIDER;
  const provider = Object.hasOwn(PROVIDERS, providerId) ? PROVIDERS[providerId] : null;
  if (!provider) return sendJson(res, 400, { error: 'Provider tidak dikenal' });

  try {
    const reply = await callProvider(provider, message);
    sendJson(res, 200, { reply: reply || '(respons kosong)' });
    logQuery(providerId, message, (reply || '').length, 'ok');
  } catch (err) {
    if (!err.status) console.error('[chat]', err.message);
    sendJson(res, err.status || 500, { error: err.message || 'Kesalahan internal' });
    logQuery(providerId, message, 0, 'error');
  }
}

/* Mencatat pertanyaan ke ai_query_log. Gagal di sini tidak boleh memengaruhi respons chat. */
function logQuery(provider, question, answerChars, status) {
  db.query(
    'insert into ai_query_log (provider, question, answer_chars, status) values ($1, $2, $3, $4)',
    [String(provider), question.slice(0, 200), answerChars, status]
  ).catch((err) => console.error('[log] ai_query_log:', err.message));
}

function handleProviders(req, res) {
  const list = Object.entries(PROVIDERS).map(([id, p]) => ({
    id, configured: isConfigured(p), model: resolveProvider(p).model
  }));
  sendJson(res, 200, { default: DEFAULT_PROVIDER, providers: list });
}

function serveStatic(req, res) {
  const urlPath = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  const rel = urlPath === '/' ? 'index.html' : urlPath.replace(/^\/+/, '');
  const file = path.resolve(ROOT, rel);
  // Hanya izinkan file di dalam ROOT dan bukan folder server/ atau tests/.
  const blocked = /^(server|tests|node_modules)([\\/]|$)/.test(path.relative(ROOT, file));
  if (!file.startsWith(ROOT + path.sep) || blocked) return send(res, 404, 'Not found');
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) return send(res, 404, 'Not found');
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(file)] || 'application/octet-stream',
      'Content-Length': st.size,
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      'Content-Security-Policy': "default-src 'self'; style-src 'self'; script-src 'self'; img-src 'self' data:; connect-src 'self'; base-uri 'none'; form-action 'none'"
    });
    fs.createReadStream(file).pipe(res);
  });
}

/* Cek koneksi Postgres Neon. */
async function handleHealth(req, res) {
  try {
    const { rows } = await db.query('select now() as now, version() as version');
    sendJson(res, 200, { ok: true, database: 'neon', time: rows[0].now });
  } catch (err) {
    console.error('[health] database error:', err.message);
    sendJson(res, 503, { ok: false, error: 'Database tidak tersedia' });
  }
}

/* Mengembalikan identitas pengguna dari JWT Neon Auth (Authorization: Bearer). */
async function handleMe(req, res) {
  const payload = await verifyBearer(req.headers.authorization);
  if (!payload) return sendJson(res, 401, { error: 'Token tidak valid atau kedaluwarsa' });
  sendJson(res, 200, { user: { id: payload.sub, email: payload.email, name: payload.name } });
}

/* Meneruskan permintaan ke Neon Function `hello` yang sudah di-deploy. */
async function handleHelloFunction(req, res) {
  const suffix = process.env.NEON_FUNCTION_HOST_SUFFIX;
  const branchId = process.env.NEON_BRANCH_ID;
  if (!suffix || !branchId) return sendJson(res, 503, { error: 'Neon Functions belum dikonfigurasi' });
  const host = suffix.startsWith(".") ? suffix.slice(1) : suffix;
  const target = `https://${branchId}-hello.${host}/`;
  try {
    const upstream = await fetch(target, { signal: AbortSignal.timeout(15000) });
    const text = await upstream.text();
    sendJson(res, upstream.ok ? 200 : 502, { ok: upstream.ok, message: upstream.ok ? text : 'Function tidak merespons' });
  } catch (err) {
    console.error('[function] hello error:', err.message);
    sendJson(res, 502, { ok: false, error: 'Function tidak dapat dihubungi' });
  }
}

const server = http.createServer((req, res) => {
  if (req.method === 'POST' && req.url === '/api/chat') return handleChat(req, res);
  if (req.method === 'GET' && req.url === '/api/providers') return handleProviders(req, res);
  if (req.method === 'GET' && req.url === '/api/health') return handleHealth(req, res);
  if (req.method === 'GET' && req.url === '/api/me') return handleMe(req, res);
  if (req.method === 'GET' && req.url === '/api/functions/hello') return handleHelloFunction(req, res);
  if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'Method not allowed');
  return serveStatic(req, res);
});

server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') console.error(`Port ${PORT} sudah dipakai. Jalankan dengan PORT=<nomor> lain.`);
  else console.error(err);
  process.exit(1);
});

server.listen(PORT, HOST, () => {
  console.log(`EV Service Assistant berjalan di http://${HOST}:${PORT}`);
});
