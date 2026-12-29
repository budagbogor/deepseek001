# EV Service Assistant v2.1

Panduan servis sistem tegangan tinggi (HV) mobil listrik yang beredar di Indonesia, dengan asisten AI untuk mekanik.

> **Peringatan keselamatan:** Aplikasi ini adalah alat bantu, bukan pengganti repair manual resmi pabrikan. Sistem HV dapat menyebabkan cedera fatal. Selalu ikuti prosedur LOTO dan gunakan APD yang sesuai. Verifikasi setiap nilai spesifik (torsi, kode DTC, nilai resistansi, interval servis) di repair manual model terkait.

## Struktur

```
index.html                 Markup aplikasi (SPA berbasis hash)
assets/css/style.css       Stylesheet (tema gelap/terang, responsif)
assets/js/app.js           Logika aplikasi, knowledge base lokal, pemanggilan AI
assets/js/data/systems.js  Data panduan 8 sistem HV
server/server.js           Server statis + proxy AI (kunci API di server)
tests/server.test.cjs      Uji backend (node:test)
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

Mode alternatif: isi API key langsung di **Pengaturan AI**. Key tersimpan di `localStorage` browser dan dikirim langsung ke provider. Cara ini hanya untuk penggunaan pribadi.

## Pengujian

```powershell
npm test                      # uji backend, tanpa browser
npm run test:e2e              # uji browser (memerlukan Microsoft Edge atau Chrome)
```

## Keamanan

- Kunci API tidak pernah dikirim ke browser ketika memakai proxy.
- Server membatasi ukuran body (32 KB), panjang pertanyaan (4.000 karakter), dan laju permintaan (20 per menit per IP).
- Hanya file dalam folder proyek yang disajikan. `server/` dan `tests/` diblokir.
- Header keamanan: CSP ketat, `X-Content-Type-Options`, dan `Referrer-Policy`.
- Server terikat ke `127.0.0.1` secara default. Jika dibuka ke jaringan, letakkan di belakang reverse proxy dengan TLS dan autentikasi.

## Batasan yang diketahui

- Konten sistem bersifat umum. Nilai spesifik belum diisi karena bergantung model dan tahun, dan memerlukan repair manual resmi.
- Rate limit disimpan di memori, sehingga tidak berbagi antar-proses.
- Riwayat chat tidak disimpan.
