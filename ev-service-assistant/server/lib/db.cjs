/* Koneksi Postgres Neon untuk server Node yang berjalan lama: pool node-postgres.
   Memakai DATABASE_URL (pooled). Koneksi dibuat lazy dan tidak dibuka saat modul dimuat. */
'use strict';

const { Pool } = require('pg');

let pool = null;

function getPool() {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL belum diatur. Jalankan `neon deploy` untuk membuat .env.local.');
  if (!pool) {
    pool = new Pool({
      connectionString: process.env.DATABASE_URL,
      ssl: { rejectUnauthorized: true },
      max: 5,
      idleTimeoutMillis: 30000,
      connectionTimeoutMillis: 10000
    });
    pool.on('error', (err) => console.error('[db] idle client error:', err.message));
  }
  return pool;
}

async function query(text, params = []) {
  return getPool().query(text, params);
}

async function close() {
  if (pool) {
    await pool.end();
    pool = null;
  }
}

module.exports = { query, close };
