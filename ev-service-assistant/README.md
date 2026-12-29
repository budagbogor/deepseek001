# EV Service Assistant v2.1

Panduan servis sistem tegangan tinggi (HV) mobil listrik yang beredar di Indonesia, dengan asisten AI untuk mekanik.

> **Peringatan keselamatan:** Aplikasi ini adalah alat bantu, bukan pengganti repair manual resmi pabrikan. Sistem HV dapat menyebabkan cedera fatal. Selalu ikuti prosedur LOTO dan gunakan APD yang sesuai. Verifikasi setiap nilai spesifik (torsi, kode DTC, nilai resistansi, interval servis) di repair manual model terkait.

## Struktur

```
index.html                 Markup aplikasi (SPA berbasis hash)
assets/css/style.css       Stylesheet (tema gelap/terang, responsif)
assets/js/app.js           Logika aplikasi, knowledge base lokal, pemanggilan AI
assets/js/data/systems.js  Data panduan 8 sistem HV
server/server.js           Server statis, proxy AI, dan endpoint Neon
server/lib/db.cjs          Koneksi Postgres Neon (pg, pool lazy)
server/lib/auth.cjs        Verifikasi JWT Neon Auth (jose, JWKS)
server/lib/env.cjs         Pemuat .env.local tanpa dependensi tambahan
scripts/build.cjs          Pemeriksaan build (sintaks JS, CSP inline)
neon.ts                    Deklarasi layanan Neon (auth, functions)
hello.ts                   Neon Function contoh (`hello`)
tests/server.test.cjs      Uji backend (node:test)
tests/neon.test.cjs        Uji integrasi Neon (DB, Auth, Function)
tests/e2e.cjs              Uji browser (puppeteer-core + Edge/Chrome)
```

## Menjalankan

Butuh Node.js 18 atau lebih baru.

```powershell
# Dependensi (sekali saja)
npm install

# Mode development (auto-restart saat server/server.js berubah)
npm run dev

# Tanpa AI (knowledge base lokal saja)
npm start

# Dengan proxy AI: kunci hanya dibaca di server
$env:OPENAI_API_KEY="sk-..."; npm start
```

Buka `http://127.0.0.1:8080`. Jika salah satu kunci (`OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `GEMINI_API_KEY`, `DEEPSEEK_API_KEY`, `GROQ_API_KEY`) diatur di server, pilihan **Backend Proxy** muncul di Pengaturan AI.

Provider default adalah **Gemini** (`gemini-3.8-flash`, stabil menurut dokumentasi Google). Ubah dengan `GEMINI_MODEL` atau pilih provider lain lewat `DEFAULT_AI_PROVIDER`.

**Endpoint custom OpenAI-compatible (mis. SumoPod):** isi di server, jangan di browser:

```text
CUSTOM_AI_BASE_URL=https://ai.sumopod.com/v1   # tanpa /chat/completions; kode menambahkannya sendiri
CUSTOM_AI_API_KEY=<kunci API>
CUSTOM_AI_MODEL=<nama model dari dokumentasi SumoPod>
```

Base URL dan nama model tidak ditebak oleh aplikasi; keduanya wajib diisi. Jika salah satu belum diatur, `/api/chat` menjawab 503.

Mode alternatif: isi API key langsung di **Pengaturan AI**. Key tersimpan di `localStorage` browser dan dikirim langsung ke provider. Cara ini hanya untuk penggunaan pribadi.

## Neon (Postgres, Auth, Functions)

Proyek ini terhubung ke Neon project `deepseek001`, branch `production`. Kredensial disimpan di `.env.local` (tidak di-commit).

Variabel di `.env.local`:

| Variabel | Fungsi |
|---|---|
| `DATABASE_URL` | Koneksi Postgres (pooled) untuk server |
| `DATABASE_URL_UNPOOLED` | Koneksi langsung (untuk migrasi) |
| `NEON_BRANCH_ID` | ID branch, dipakai untuk URL Function |
| `NEON_FUNCTION_HOST_SUFFIX` | Sufiks host Neon Functions (boleh diawali titik) |
| `NEON_AUTH_BASE_URL` | Base URL Neon Auth |
| `NEON_AUTH_JWKS_URL` | JWKS untuk verifikasi JWT Neon Auth |

Endpoint yang tersedia:

- `GET /api/health`: cek koneksi Postgres (200 `{ok:true}` atau 503).
- `GET /api/me`: identitas pengguna dari `Authorization: Bearer <jwt>` (200 atau 401).
- `GET /api/functions/hello`: meneruskan panggilan ke Neon Function `hello` (200 atau 502).
- `POST /api/chat`: setiap percakapan dicatat ke tabel `ai_query_log` (provider, pertanyaan terpotong 200 karakter, panjang jawaban, status). Pencatatan gagal tidak memengaruhi respons.

Deploy Function: `neon deploy`. Tabel `ai_query_log` dibuat lewat migrasi di branch `production`.

## Pengujian

```powershell
npm run build                 # pemeriksaan sintaks dan CSP
npm test                      # uji backend, tanpa browser
npm run test:neon             # uji integrasi Neon (butuh .env.local)
npm run test:e2e              # uji browser (memerlukan Microsoft Edge atau Chrome)
```

## Keamanan

- Kunci API tidak pernah dikirim ke browser ketika memakai proxy.
- Server membatasi ukuran body (32 KB), panjang pertanyaan (4.000 karakter), dan laju permintaan (20 per menit per IP).
- Hanya file dalam folder proyek yang disajikan. `server/` dan `tests/` diblokir.
- Header keamanan: CSP ketat, `X-Content-Type-Options`, dan `Referrer-Policy`.
- Server terikat ke `127.0.0.1` secara default. Jika dibuka ke jaringan, letakkan di belakang reverse proxy dengan TLS dan autentikasi.
- Koneksi database memakai TLS dengan `rejectUnauthorized: true`.

## Batasan yang diketahui

- Konten sistem bersifat umum. Nilai spesifik belum diisi karena bergantung model dan tahun, dan memerlukan repair manual resmi.
- Rate limit disimpan di memori, sehingga tidak berbagi antar-proses.
- Riwayat chat tidak disimpan di browser.
- `npm install` melaporkan 5 kerentanan tingkat high; belum ditangani.
