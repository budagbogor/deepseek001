/* =========================================================
   EV Service Assistant — Application logic
   Tanpa dependensi eksternal. Semua state tersimpan di localStorage.
   ========================================================= */
(() => {
  'use strict';

  /* ---------- Konfigurasi provider AI ---------- */
  const PROVIDERS = {
    openai: {
      label: 'OpenAI', baseUrl: 'https://api.openai.com/v1',
      models: ['gpt-4o-mini', 'gpt-4o', 'gpt-4.1-mini', 'gpt-4.1', 'o4-mini'], format: 'openai'
    },
    anthropic: {
      label: 'Anthropic', baseUrl: 'https://api.anthropic.com/v1',
      models: ['claude-3-5-sonnet-latest', 'claude-3-5-haiku-latest', 'claude-3-opus-latest'], format: 'anthropic'
    },
    gemini: {
      label: 'Gemini', baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
      models: ['gemini-3.8-flash', 'gemini-3.6-flash', 'gemini-3.1-flash-lite', 'gemini-helium'], format: 'gemini'
    },
    custom: {
      label: 'Custom (OpenAI-compatible, mis. SumoPod)', baseUrl: '',
      models: [], format: 'openai'
    },
    deepseek: {
      label: 'DeepSeek', baseUrl: 'https://api.deepseek.com/v1',
      models: ['deepseek-chat', 'deepseek-reasoner'], format: 'openai'
    },
    groq: {
      label: 'Groq', baseUrl: 'https://api.groq.com/openai/v1',
      models: ['llama-3.1-70b-versatile', 'llama-3.1-8b-instant', 'mixtral-8x7b-32768'], format: 'openai'
    },
    openrouter: {
      label: 'OpenRouter', baseUrl: 'https://openrouter.ai/api/v1',
      models: ['openai/gpt-4o-mini', 'anthropic/claude-3.5-sonnet', 'google/gemini-1.5-flash'], format: 'openai'
    },
    ollama: {
      label: 'Ollama', baseUrl: 'http://localhost:11434/v1',
      models: ['llama3.1', 'qwen2.5', 'mistral'], format: 'openai'
    },
    custom: {
      label: 'Custom', baseUrl: 'https://your-endpoint/v1', models: [], format: 'openai'
    }
  };

  const DEFAULT_SYSTEM_PROMPT =
    'Anda adalah EV Service Assistant, mekanik senior mobil listrik yang ahli dalam servis kendaraan listrik ' +
    'yang beredar di Indonesia (BYD, Wuling, Chery, Jaecoo, Geely, AION, Hyundai, VinFast, Changan, dll.). ' +
    'Berikan prosedur yang akurat, lengkap, dan praktis. Selalu tekankan prosedur keselamatan tegangan tinggi ' +
    '(LOTO, service plug, APD). Jika informasi tidak pasti, katakan dengan jujur dan sarankan merujuk ke ' +
    'repair manual resmi pabrikan. Gunakan bahasa Indonesia.';

  const AI_TIMEOUT_MS = 60000;
  const SETTINGS_KEYS = ['provider', 'baseUrl', 'apiKey', 'model', 'systemPrompt', 'temperature'];

  /* ---------- Util ---------- */
  const $ = (id) => document.getElementById(id);

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, (c) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[c]));
  }

  /* Markdown minimal & aman: input di-escape dulu, lalu hanya tag tertentu yang dibentuk. */
  function formatMarkdown(text) {
    const lines = escapeHtml(text).split('\n');
    const out = [];
    let listType = null;
    const closeList = () => { if (listType) { out.push(`</${listType}>`); listType = null; } };
    const inline = (s) => s
      .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
      .replace(/`([^`]+)`/g, '<code>$1</code>');

    for (const raw of lines) {
      const ol = raw.match(/^\s*\d+[.)]\s+(.*)$/);
      const ul = raw.match(/^\s*[-•]\s+(.*)$/);
      if (ol || ul) {
        const type = ol ? 'ol' : 'ul';
        if (listType !== type) { closeList(); out.push(`<${type}>`); listType = type; }
        out.push(`<li>${inline((ol || ul)[1])}</li>`);
      } else if (raw.trim() === '') {
        closeList();
      } else {
        closeList();
        out.push(`<p>${inline(raw)}</p>`);
      }
    }
    closeList();
    return out.join('');
  }

  function toast(msg) {
    const t = document.createElement('div');
    t.className = 'toast';
    t.setAttribute('role', 'status');
    t.textContent = msg;
    document.body.appendChild(t);
    setTimeout(() => t.remove(), 2500);
  }

  /* ---------- Navigasi & tema ---------- */
  function navigate(page, { updateHash = true } = {}) {
    const target = document.getElementById('page-' + page);
    if (!target) return;
    document.querySelectorAll('.page').forEach((p) => p.classList.remove('active'));
    target.classList.add('active');
    document.querySelectorAll('.nav-item').forEach((n) => {
      const on = n.dataset.nav === page;
      n.classList.toggle('active', on);
      if (on) n.setAttribute('aria-current', 'page'); else n.removeAttribute('aria-current');
    });
    $('sidebar').classList.remove('open');
    if (updateHash && location.hash !== '#' + page) history.replaceState(null, '', '#' + page);
    window.scrollTo(0, 0);
    if (page === 'ai') updateAiModeBadge();
    if (page === 'settings') loadSettingsToForm();
    if (page === 'dashboard') renderStatusPanel();
  }

  function applyTheme(theme) {
    document.body.dataset.theme = theme;
    const btn = $('themeBtn');
    btn.textContent = theme === 'dark' ? '🌙' : '☀️';
    btn.setAttribute('aria-label', theme === 'dark' ? 'Beralih ke tema terang' : 'Beralih ke tema gelap');
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.content = theme === 'dark' ? '#0a0f1a' : '#f4f6fa';
  }

  function toggleTheme() {
    const next = document.body.dataset.theme === 'dark' ? 'light' : 'dark';
    localStorage.setItem('ev_theme', next);
    applyTheme(next);
  }

  /* ---------- Accordion & filter tabel ---------- */
  function setAccordion(header, open) {
    const body = header.nextElementSibling;
    body.classList.toggle('open', open);
    header.setAttribute('aria-expanded', String(open));
    const icon = header.querySelector('.acc-icon');
    if (icon) icon.textContent = open ? '▲' : '▼';
  }

  function toggleAccordion(header) {
    setAccordion(header, !header.nextElementSibling.classList.contains('open'));
  }

  function filterTable(tableId, query) {
    const q = query.trim().toLowerCase();
    document.querySelectorAll('#' + tableId + ' tbody tr').forEach((r) => {
      r.hidden = q !== '' && !r.textContent.toLowerCase().includes(q);
    });
  }

  /* ---------- Pengaturan AI ---------- */
  function getSettings() {
    const g = (k, d = '') => localStorage.getItem('ev_' + k) ?? d;
    const provider = g('provider', 'openai');
    const cfg = PROVIDERS[provider] || PROVIDERS.openai;
    return {
      provider,
      baseUrl: g('baseUrl', cfg.baseUrl),
      apiKey: g('apiKey'),
      model: g('model', cfg.models[0] || ''),
      systemPrompt: g('systemPrompt'),
      temperature: parseFloat(g('temperature', '0.3'))
    };
  }

  /* Backend proxy: kunci API ada di server. Diaktifkan jika /api/providers merespons. */
  let serverProvider = null;

  function hasAI(s) {
    if (s.provider === 'proxy') return Boolean(serverProvider);
    return Boolean(s.apiKey) || s.provider === 'ollama';
  }

  async function detectServer() {
    try {
      const res = await fetch('/api/providers', { cache: 'no-store' });
      if (!res.ok) return;
      const { providers, default: defaultId } = await res.json();
      const ready = providers.find((p) => p.id === defaultId && p.configured) || providers.find((p) => p.configured);
      serverProvider = ready ? ready.id : null;
      if (serverProvider && localStorage.getItem('ev_provider') !== 'proxy' && !localStorage.getItem('ev_manual')) {
        localStorage.setItem('ev_provider', 'proxy');
      }
      if (!$('cfgProvider').querySelector('option[value="proxy"]')) {
        const opt = new Option('🛡️ Backend Proxy (kunci di server)', 'proxy');
        $('cfgProvider').prepend(opt);
      }
      loadSettingsToForm();
      updateAiModeBadge();
      renderStatusPanel();
    } catch (_) {
      // Tidak ada backend: aplikasi tetap berjalan sebagai static site.
    }
  }

  function saveSettings() {
    const values = {
      provider: $('cfgProvider').value,
      baseUrl: $('cfgBaseUrl').value.trim(),
      apiKey: $('cfgApiKey').value.trim(),
      model: $('cfgModel').value.trim(),
      systemPrompt: $('cfgSystemPrompt').value,
      temperature: $('cfgTemp').value
    };
    Object.entries(values).forEach(([k, v]) => localStorage.setItem('ev_' + k, v));
    localStorage.setItem('ev_manual', '1');
    toast('✅ Pengaturan disimpan');
    updateAiModeBadge();
    renderStatusPanel();
  }

  function resetSettings() {
    SETTINGS_KEYS.forEach((k) => localStorage.removeItem('ev_' + k));
    loadSettingsToForm();
    toast('↺ Pengaturan direset');
    updateAiModeBadge();
    renderStatusPanel();
  }

  function clearKey() {
    localStorage.removeItem('ev_apiKey');
    $('cfgApiKey').value = '';
    toast('🗑️ API key dihapus');
    updateAiModeBadge();
    renderStatusPanel();
  }

  function loadSettingsToForm() {
    const s = getSettings();
    $('cfgProvider').value = s.provider;
    $('cfgBaseUrl').value = s.baseUrl;
    $('cfgApiKey').value = s.apiKey;
    $('cfgModel').value = s.model;
    $('cfgSystemPrompt').value = s.systemPrompt;
    $('cfgTemp').value = s.temperature;
    $('tempVal').textContent = s.temperature;
    populateModelSuggestions(s.provider);
  }

  function onProviderChange() {
    const p = $('cfgProvider').value;
    const cfg = PROVIDERS[p];
    if (cfg) {
      $('cfgBaseUrl').value = cfg.baseUrl;
      if (cfg.models.length && !cfg.models.includes($('cfgModel').value)) {
        $('cfgModel').value = cfg.models[0];
      }
    }
    populateModelSuggestions(p);
  }

  function populateModelSuggestions(provider) {
    const dl = $('modelSuggestions');
    dl.innerHTML = '';
    (PROVIDERS[provider]?.models || []).forEach((m) => {
      const opt = document.createElement('option');
      opt.value = m;
      dl.appendChild(opt);
    });
  }

  function updateAiModeBadge() {
    const s = getSettings();
    const badge = $('aiModeBadge');
    if (hasAI(s)) {
      badge.textContent = 'Mode: AI (' + s.model + ')';
      badge.className = 'badge badge-success';
    } else {
      badge.textContent = 'Mode: Rule-Based';
      badge.className = 'badge badge-info';
    }
  }

  function renderStatusPanel() {
    const s = getSettings();
    const ai = hasAI(s);
    $('statusPanel').innerHTML = `
      <span><span class="status-dot ${ai ? 'dot-ok' : 'dot-warn'}"></span> AI: ${ai ? 'Aktif (' + escapeHtml(s.model) + ')' : 'Belum dikonfigurasi'}</span>
      <span><span class="status-dot dot-ok"></span> Provider: ${escapeHtml(PROVIDERS[s.provider]?.label || s.provider)}</span>
      <span><span class="status-dot dot-ok"></span> Knowledge Base Lokal: Aktif</span>`;
  }

  /* ---------- Pemanggilan AI ---------- */
  function buildSystemPrompt() {
    return getSettings().systemPrompt.trim() || DEFAULT_SYSTEM_PROMPT;
  }

  async function fetchWithTimeout(url, options) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), AI_TIMEOUT_MS);
    try {
      return await fetch(url, { ...options, signal: controller.signal });
    } catch (err) {
      if (err.name === 'AbortError') throw new Error('Permintaan melewati batas waktu ' + AI_TIMEOUT_MS / 1000 + ' detik');
      throw err;
    } finally {
      clearTimeout(timer);
    }
  }

  async function readOrThrow(res) {
    if (!res.ok) {
      const body = (await res.text()).slice(0, 300);
      throw new Error('HTTP ' + res.status + ': ' + body);
    }
    return res.json();
  }

  async function callAI(userMsg) {
    const s = getSettings();
    if (s.provider === 'proxy') {
      const res = await fetchWithTimeout('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ provider: serverProvider, message: userMsg })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'HTTP ' + res.status);
      return data.reply;
    }

    const sys = buildSystemPrompt();
    const format = (PROVIDERS[s.provider] || PROVIDERS.openai).format;
    const base = s.baseUrl.replace(/\/$/, '');

    if (format === 'openai') {
      const res = await fetchWithTimeout(base + '/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(s.apiKey ? { Authorization: 'Bearer ' + s.apiKey } : {})
        },
        body: JSON.stringify({
          model: s.model,
          messages: [
            { role: 'system', content: sys },
            { role: 'user', content: userMsg }
          ],
          temperature: s.temperature
        })
      });
      const data = await readOrThrow(res);
      return data.choices?.[0]?.message?.content || '(respons kosong)';
    }

    if (format === 'anthropic') {
      const res = await fetchWithTimeout(base + '/messages', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': s.apiKey,
          'anthropic-version': '2023-06-01',
          'anthropic-dangerous-direct-browser-access': 'true'
        },
        body: JSON.stringify({
          model: s.model,
          max_tokens: 2048,
          temperature: s.temperature,
          system: sys,
          messages: [{ role: 'user', content: userMsg }]
        })
      });
      const data = await readOrThrow(res);
      return data.content?.filter((c) => c.type === 'text').map((c) => c.text).join('\n') || '(respons kosong)';
    }

    if (format === 'gemini') {
      // API key dikirim lewat header, bukan query string, agar tidak tercatat di log/riwayat URL.
      const url = `${base}/models/${encodeURIComponent(s.model)}:generateContent`;
      const res = await fetchWithTimeout(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': s.apiKey },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: sys }] },
          contents: [{ role: 'user', parts: [{ text: userMsg }] }],
          generationConfig: { temperature: s.temperature }
        })
      });
      const data = await readOrThrow(res);
      const parts = data.candidates?.[0]?.content?.parts || [];
      return parts.map((p) => p.text).filter(Boolean).join('\n') || '(respons kosong)';
    }

    throw new Error('Format provider tidak dikenal: ' + format);
  }

  async function testConnection() {
    const out = $('testResult');
    out.innerHTML = '<span class="status-dot dot-warn"></span> Menguji koneksi...';
    saveSettings();
    try {
      const reply = await callAI('Balas dengan satu kata: OK');
      out.innerHTML = `<span class="status-dot dot-ok"></span> <strong>Koneksi berhasil.</strong> Respons: "${escapeHtml(reply.slice(0, 120))}"`;
    } catch (err) {
      out.innerHTML = `<span class="status-dot dot-off"></span> <strong>Koneksi gagal:</strong> ${escapeHtml(err.message)}`;
    }
  }

  /* ---------- Knowledge base lokal (fallback tanpa API) ----------
     Catatan: kode DTC dan angka teknis di bawah bersifat contoh umum.
     Selalu verifikasi dengan scan tool dan repair manual resmi model terkait. */
  const KNOWLEDGE_BASE = [
    {
      keywords: ['baterai', 'hv', 'melepas', 'service plug', 'lockout', 'loto', 'atto 1'],
      answer: `**Prosedur Melepas Baterai HV (umum untuk EV Indonesia):**

1. Matikan kendaraan, lepaskan kunci, aktifkan parking brake.
2. Buka akses service plug (biasanya di bawah kursi penumpang atau area bagasi — cek manual model).
3. Lepaskan/putar service plug ke posisi OFF sesuai petunjuk manual.
4. Tunggu minimal 10 menit untuk discharge kapasitor.
5. Verifikasi tegangan 0V pada terminal motor dengan multimeter HV.
6. Insulasi semua konektor HV yang terbuka.
7. Pasang tag LOTO.

⚠️ Gunakan APD isolasi kelas 0. Jangan bekerja sendiri.`
    },
    {
      keywords: ['obc', 'charger', 'tidak mengisi', 'gagal charge', 'ngecas', 'pengisian'],
      answer: `**Diagnosis OBC Tidak Mengisi:**

1. **Cek input AC** — Pastikan tegangan 200–240V pada terminal input OBC.
2. **Cek konektor** — Periksa korosi/kerusakan pada port charging dan kabel.
3. **Scan tool** — Baca DTC OBC dan catat kode persisnya.
4. **Cek fuse HV** — Pastikan fuse ke OBC tidak putus.
5. **Cek pilot signal** — Pastikan komunikasi EVSE dan OBC berjalan (sinyal CP/PP).

Jika OBC rusak, penggantian unit diperlukan. Stok OBC di bengkel umum terbatas.

⚠️ Untuk kendaraan dalam garansi, arahkan ke diler resmi.`
    },
    {
      keywords: ['bms', 'kode error', 'dtc', 'reset', 'imbalance', 'sel'],
      answer: `**BMS Error & Reset:**

**Langkah diagnosis:**
1. Scan tool: baca tegangan sel/modul. Selisih antar sel yang besar menandakan imbalance — ambang batas pastikan pada manual model.
2. Periksa suhu baterai (min/max). Suhu ekstrem dapat memicu DTC.
3. Cek konektor BMS dan wiring harness.

**Reset BMS:**
- Beberapa model memerlukan prosedur kalibrasi/learning via scan tool.
- Hapus DTC hanya setelah akar masalah diperbaiki.
- Jika imbalance parah, diperlukan balancing atau penggantian modul.

⚠️ Penggantian sel eceran tidak efektif pada baterai tua. Kode DTC spesifik harus diverifikasi di manual resmi model.`
    },
    {
      keywords: ['servis berkala', 'maintenance', 'wuling', 'aira', '20000', '20.000'],
      answer: `**Servis Berkala Wuling Air EV (dan EV umumnya):**

**Interval resmi Wuling Air EV (menurut data yang tercatat di aplikasi):**
- Oli reducer: GL-5 75W-90, 1,0L — setiap 20.000 km
- Minyak rem: DOT4, 0,55L

**Item pemeriksaan umum (EV):**
1. Baterai HV: tegangan sel, suhu, SOH via scan tool.
2. Motor & inverter: kebocoran coolant, suara abnormal.
3. OBC & DC-DC: fungsi charging, tegangan 12V.
4. Rem: ketebalan pad, fungsi regen.
5. Coolant: level dan kondisi.
6. Sistem 12V: aki, fuse, lampu.
7. Ban & suspensi.

**Sumber:** verifikasi di buku servis/situs resmi Wuling Indonesia.`
    },
    {
      keywords: ['motor', 'inverter', 'tidak jalan', 'tidak bergerak', 'ready'],
      answer: `**Motor Tidak Bergerak / Kendaraan Tidak Jalan:**

1. **Cek indikator READY** — Apakah kendaraan masuk mode READY?
2. **Cek 12V battery** — Tegangan rendah dapat mencegah kontaktor HV menutup.
3. **Scan tool** — Baca DTC: kontaktor, resolver motor, inverter.
4. **Cek kontaktor HV** — Apakah terdengar bunyi klik saat READY?
5. **Cek resolver/sensor posisi rotor** — Kabel dan konektor.
6. **Cek inverter** — DTC terkait IGBT fault atau overcurrent.

Jika kontaktor tidak menutup: periksa rangkaian pre-charge dan fuse HV.`
    },
    {
      keywords: ['dc-dc', '12v', 'aki', 'baterai 12'],
      answer: `**DC-DC Converter Diagnosis:**

**Fungsi:** Menurunkan HV ke 12V untuk sistem auxiliaries.

**Pemeriksaan:**
1. Kendaraan READY: ukur output DC-DC (umumnya sekitar 13,8–14,4V; cek nilai pada manual model).
2. Jika 0V: periksa fuse 12V yang terhubung, konektor, dan input HV.
3. Scan tool: DTC terkait DC-DC.
4. Jika output rendah: kemungkinan DC-DC lemah atau beban berlebih.

**Catatan:** Aki 12V yang lemah dapat menyebabkan masalah "tidak bisa READY" pada EV.`
    },
    {
      keywords: ['geely', 'ex2', 'diagram', 'wiring', 'kabel'],
      answer: `**Geely EX2 — Sumber Data Servis:**

- Data diagram dan manual servis yang beredar di internet berasal dari unggahan pihak ketiga, bukan saluran resmi pabrikan.
- Keaslian, kelengkapan, dan legalitas penggunaannya tidak dapat dijamin.
- Gunakan hanya sebagai referensi awal dan selalu verifikasi dengan sumber resmi.

**Interval servis resmi Geely EX5/EX2 (menurut data aplikasi):** setiap 10.000 km atau 1 tahun; minyak rem DOT4.`
    },
    {
      keywords: ['chery', 'cherry', 'omoda', 'e5'],
      answer: `**Chery Omoda E5 — Data Servis:**

- Manual pemilik tersedia gratis (versi Inggris).
- Interval servis: 10.000 km / 6 bulan.
- Pemeriksaan: HV, coolant, rem, ban.
- Garansi baterai: seumur hidup (syarat & ketentuan berlaku).

⚠️ Manual servis tingkat bengkel tidak terbuka untuk bengkel independen.`
    },
    {
      keywords: ['hyundai', 'kona', 'neira'],
      answer: `**Hyundai EV di Indonesia:**

- **Kona Electric:** ~64 kWh, ~450 km. Model awal Hyundai di RI.
- **Neira EV:** SUV 7-seater, baterai 42/51,4 kWh, jarak tempuh 404–490 km. CKD lokal, TKDN >60%.

**Catatan servis:** Untuk data TSB model global Hyundai, cek NHTSA AS (ringkasan CSV gratis). Manual servis lengkap hanya untuk jaringan resmi.`
    }
  ];

  const KB_FALLBACK = `Maaf, knowledge base lokal belum menemukan prosedur spesifik untuk pertanyaan tersebut.

Coba gunakan kata kunci: **baterai, OBC, BMS, motor, DC-DC, servis berkala, Geely EX2, Chery Omoda E5, Hyundai, atau lockout**.

Untuk jawaban yang lebih lengkap, atur API key AI di menu **Pengaturan AI**.`;

  /* Pencocokan token utuh agar kata pendek (mis. "aki") tidak cocok di tengah kata lain ("makin").
     Kata kunci berisi spasi, tanda hubung, atau angka dicocokkan sebagai frasa. */
  function localAI(msg) {
    const lower = msg.toLowerCase();
    const tokens = new Set(lower.split(/[^a-z0-9.\-]+/).filter(Boolean));
    let best = null;
    let bestScore = 0;
    for (const item of KNOWLEDGE_BASE) {
      const score = item.keywords.reduce((n, k) => {
        const hit = /[\s\-\d]/.test(k) ? lower.includes(k) : tokens.has(k);
        return n + (hit ? 1 : 0);
      }, 0);
      if (score > bestScore) { best = item; bestScore = score; }
    }
    return best ? best.answer : KB_FALLBACK;
  }

  /* ---------- Antarmuka chat ---------- */
  let aiBusy = false;

  function updateAiMessageArea(el, html) {
    el.innerHTML = html;
  }

  async function sendAI(question) {
    if (aiBusy) return;
    const input = $('aiInput');
    const msg = (question ?? input.value).trim();
    if (!msg) return;

    aiBusy = true;
    const sendBtn = $('aiSendBtn');
    sendBtn.disabled = true;
    sendBtn.textContent = '...';

    const container = $('aiMessages');
    const userDiv = document.createElement('div');
    userDiv.className = 'ai-msg user';
    userDiv.textContent = msg;
    container.appendChild(userDiv);
    input.value = '';

    const botDiv = document.createElement('div');
    botDiv.className = 'ai-msg bot';
    botDiv.textContent = '⏳ Memproses...';
    container.appendChild(botDiv);
    container.scrollTop = container.scrollHeight;

    const s = getSettings();
    try {
      let reply;
      if (hasAI(s)) {
        reply = await callAI(msg);
      } else {
        await new Promise((r) => setTimeout(r, 300));
        reply = localAI(msg);
      }
      updateAiMessageArea(botDiv, formatMarkdown(reply));
    } catch (err) {
      updateAiMessageArea(botDiv,
        `<p>⚠️ <strong>Gagal memanggil AI:</strong> ${escapeHtml(err.message)}</p>` +
        `<p>Fallback ke knowledge base lokal:</p>` + formatMarkdown(localAI(msg)));
    } finally {
      aiBusy = false;
      sendBtn.disabled = false;
      sendBtn.textContent = 'Kirim';
      container.scrollTop = container.scrollHeight;
    }
  }

  /* ---------- Dashboard ---------- */
  function renderDashboardStatus() { renderStatusPanel(); }

  /* ---------- Panduan sistem (dirender dari EV_SYSTEMS) ---------- */
  function renderSystems() {
    const list = $('systemList');
    const systems = window.EV_SYSTEMS || [];
    $('sysCount').textContent = systems.length + ' Sistem Utama';
    list.innerHTML = systems.map((s) => `
      <div class="accordion-item">
        <div class="accordion-header" role="button" tabindex="0" aria-expanded="false"><span>${s.icon} ${escapeHtml(s.title)}</span><span class="acc-icon" aria-hidden="true">▼</span></div>
        <div class="accordion-body">
          <p><strong>Fungsi:</strong> ${escapeHtml(s.function)}</p>
          <p><strong>Komponen Kunci:</strong></p>
          <ul>${s.components.map((c) => `<li>${escapeHtml(c)}</li>`).join('')}</ul>
          <p><strong>Prosedur / Pemeriksaan:</strong></p>
          <ol class="step-list">${s.steps.map((c) => `<li>${escapeHtml(c)}</li>`).join('')}</ol>
          ${s.cautions.map((c) => `<div class="alert alert-warning mt-16"><span class="alert-icon" aria-hidden="true">⚠️</span><div>${escapeHtml(c)}</div></div>`).join('')}
          <p class="source-note"><strong>Wajib verifikasi di manual model:</strong> ${s.verify.map(escapeHtml).join(', ')}.</p>
          <p class="source-note"><strong>Referensi:</strong> ${s.refs.map(escapeHtml).join(' · ')}</p>
        </div>
      </div>`).join('');
  }

  /* ---------- Event wiring (delegation, tanpa onclick inline) ---------- */
  function bindEvents() {
    document.addEventListener('click', (e) => {
      const t = e.target;

      const nav = t.closest('[data-nav]');
      if (nav) { navigate(nav.dataset.nav); return; }

      const acc = t.closest('.accordion-item > .accordion-header');
      if (acc) { toggleAccordion(acc); return; }

      const action = t.closest('[data-action]');
      if (action) {
        switch (action.dataset.action) {
          case 'theme': toggleTheme(); break;
          case 'toggle-sidebar': $('sidebar').classList.toggle('open'); break;
          case 'quick': sendAI(action.dataset.q); navigate('ai'); break;
          case 'save': saveSettings(); break;
          case 'test': testConnection(); break;
          case 'reset': resetSettings(); break;
          case 'clear-key': clearKey(); break;
          case 'send': sendAI(); break;
        }
        return;
      }

      // Tutup sidebar mobile saat klik di luar.
      const sidebar = $('sidebar');
      if (window.innerWidth <= 768 && sidebar.classList.contains('open') &&
          !sidebar.contains(t) && !t.closest('.mobile-toggle')) {
        sidebar.classList.remove('open');
      }
    });

    document.addEventListener('keydown', (e) => {
      if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('.accordion-item > .accordion-header, [data-nav]')) {
        e.preventDefault();
        e.target.click();
      }
      if (e.key === 'Escape') $('sidebar').classList.remove('open');
    });

    $('aiInput').addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.isComposing) sendAI();
    });

    $('cfgProvider').addEventListener('change', onProviderChange);
    $('cfgTemp').addEventListener('input', (e) => { $('tempVal').textContent = e.target.value; });

    document.querySelectorAll('[data-filter-table]').forEach((input) => {
      input.addEventListener('input', () => filterTable(input.dataset.filterTable, input.value));
    });

    window.addEventListener('hashchange', () => {
      const page = location.hash.slice(1);
      if (document.getElementById('page-' + page)) navigate(page, { updateHash: false });
    });
  }

  function initAccordions() {
    document.querySelectorAll('.accordion-item > .accordion-header').forEach((h) => {
      h.setAttribute('role', 'button');
      h.setAttribute('tabindex', '0');
      h.setAttribute('aria-expanded', 'false');
    });
  }

  function initNav() {
    document.querySelectorAll('.nav-item').forEach((n) => {
      n.setAttribute('role', 'link');
      n.setAttribute('tabindex', '0');
    });
  }

  /* ---------- Init ---------- */
  document.addEventListener('DOMContentLoaded', () => {
    applyTheme(localStorage.getItem('ev_theme') || 'dark');
    bindEvents();
    initAccordions();
    initNav();
    loadSettingsToForm();
    updateAiModeBadge();
    renderDashboardStatus();
    renderSystems();
    detectServer();

    const initial = location.hash.slice(1);
    if (initial && document.getElementById('page-' + initial)) navigate(initial, { updateHash: false });
  });
})();
