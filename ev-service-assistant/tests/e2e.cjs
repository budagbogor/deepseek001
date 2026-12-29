/* Uji end-to-end: server statis lokal + Microsoft Edge via puppeteer-core.
   Jalankan dari folder ev-service-assistant:
     npm install --no-save puppeteer-core@23
     node tests/e2e.cjs
*/
const http = require('http');
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const puppeteer = require('puppeteer-core');

const ROOT = path.join(__dirname, '..');
const EDGE_PATHS = [
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  '/usr/bin/google-chrome',
];


/* Menjalankan server/server.js yang sebenarnya agar uji mencakup backend + statis. */
function serve() {
  const port = 18500 + Math.floor(Math.random() * 500);
  const proc = spawn(process.execPath, [path.join(ROOT, 'server', 'server.js')], {
    env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', OPENAI_API_KEY: '' },
    stdio: 'ignore'
  });
  return new Promise((resolve, reject) => {
    let tries = 0;
    const ping = () => fetch(`http://127.0.0.1:${port}/api/providers`)
      .then(() => resolve({ port, close: () => proc.kill() }))
      .catch(() => (++tries > 50 ? reject(new Error('server gagal start')) : setTimeout(ping, 100)));
    ping();
  });
}

const results = [];
function check(name, ok, detail = '') {
  results.push({ name, ok });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`);
}

(async () => {
  const exe = EDGE_PATHS.find((p) => fs.existsSync(p));
  if (!exe) throw new Error('Browser Edge/Chrome tidak ditemukan');
  const server = await serve();
  const base = `http://127.0.0.1:${server.port}/`;
  const browser = await puppeteer.launch({ executablePath: exe, headless: true, args: ['--no-sandbox'] });
  const errors = [];

  try {
    const page = await browser.newPage();
    await page.setViewport({ width: 1280, height: 900 });
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    page.on('pageerror', (e) => errors.push(e.message));

    await page.goto(base, { waitUntil: 'networkidle0' });
    check('halaman dimuat tanpa JS error', errors.length === 0, errors.join(' | '));

    const css = await page.evaluate(() => getComputedStyle(document.querySelector('.sidebar')).width);
    check('stylesheet eksternal diterapkan', css === '260px', css);

    // Konten sistem dirender dari data
    const sysCount = await page.$$eval('#systemList .accordion-item', (els) => els.length);
    check('panduan sistem dirender dari data (8 sistem)', sysCount === 8, `jumlah: ${sysCount}`);

    // Navigasi sidebar
    await page.click('[data-nav="systems"]');
    let active = await page.$eval('.page.active', (el) => el.id);
    check('navigasi ke Panduan Sistem HV', active === 'page-systems', active);
    check('hash URL ter-update', (await page.evaluate(() => location.hash)) === '#systems');

    // Accordion
    const hdr = await page.$('#page-systems .accordion-header');
    await hdr.click();
    const open = await page.$eval('#page-systems .accordion-body', (el) => el.classList.contains('open'));
    const exp = await page.$eval('#page-systems .accordion-header', (el) => el.getAttribute('aria-expanded'));
    check('accordion terbuka dan aria-expanded=true', open && exp === 'true');

    // Keyboard pada accordion
    await hdr.focus();
    await page.keyboard.press('Enter');
    const closed = await page.$eval('#page-systems .accordion-body', (el) => !el.classList.contains('open'));
    check('accordion dapat ditutup via keyboard Enter', closed);

    // Filter tabel model
    await page.click('[data-nav="models"]');
    await page.type('#modelSearch', 'chery');
    const visible = await page.$$eval('#modelTable tbody tr', (rows) => rows.filter((r) => !r.hidden).length);
    check('filter tabel model', visible === 2, `baris tampak: ${visible}`);

    // Jawaban AI lokal (tanpa API key)
    await page.evaluate(() => localStorage.clear());
    await page.goto(base + '#ai', { waitUntil: 'networkidle0' });
    await page.type('#aiInput', 'Kenapa OBC tidak mengisi?');
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => !document.querySelector('#aiSendBtn').disabled, { timeout: 5000 });
    const reply = await page.$eval('#aiMessages .ai-msg.bot:last-child', (el) => el.textContent);
    check('AI lokal menjawab topik OBC', reply.includes('Diagnosis OBC'), reply.slice(0, 60));

    await page.type('#aiInput', 'pertanyaan tidak dikenal xyz');
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => !document.querySelector('#aiSendBtn').disabled, { timeout: 5000 });
    const fb = await page.$eval('#aiMessages .ai-msg.bot:last-child', (el) => el.textContent);
    check('fallback saat topik tidak dikenal', fb.includes('belum menemukan'));

    // Keamanan: input HTML harus di-escape
    await page.type('#aiInput', '<img src=x onerror=alert(1)>');
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => !document.querySelector('#aiSendBtn').disabled, { timeout: 5000 });
    const injected = await page.$('#aiMessages img');
    check('input pengguna tidak menghasilkan HTML', injected === null);

    // Settings: simpan & mode AI
    await page.click('[data-nav="settings"]');
    await page.select('#cfgProvider', 'ollama');
    const baseUrl = await page.$eval('#cfgBaseUrl', (el) => el.value);
    check('provider mengisi Base URL otomatis', baseUrl.includes('11434'), baseUrl);
    await page.click('[data-action="save"]');
    const badge = await page.$eval('#aiModeBadge', (el) => el.textContent);
    await page.click('[data-nav="ai"]');
    const badge2 = await page.$eval('#aiModeBadge', (el) => el.textContent);
    check('mode badge AI aktif setelah simpan', badge2.startsWith('Mode: AI'), badge2);
    await page.evaluate(() => localStorage.clear());

    // Tema
    await page.click('[data-action="theme"]');
    const theme = await page.evaluate(() => document.body.dataset.theme);
    check('toggle tema', theme === 'light', theme);

    // Mobile
    const m = await browser.newPage();
    await m.setViewport({ width: 390, height: 844, isMobile: true });
    await m.goto(base, { waitUntil: 'networkidle0' });
    const sbHidden = await m.$eval('.sidebar', (el) => getComputedStyle(el).transform !== 'none');
    check('sidebar tersembunyi di mobile', sbHidden);
    await m.click('.mobile-toggle');
    const sbOpen = await m.$eval('.sidebar', (el) => el.classList.contains('open'));
    check('tombol menu membuka sidebar', sbOpen);
    const overflow = await m.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    check('tidak ada overflow horizontal di mobile (beranda)', !overflow);
    await m.close();

    check('tidak ada JS error sepanjang uji', errors.length === 0, errors.join(' | '));
  } finally {
    await browser.close();
    server.close();
  }

  const failed = results.filter((r) => !r.ok).length;
  console.log(`\n${results.length - failed}/${results.length} lulus`);
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
