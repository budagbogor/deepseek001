/* "Build" untuk app statis + server Node: memeriksa sintaks setiap sumber
   dan memastikan index.html tidak memakai handler inline yang diblokir CSP. */
'use strict';

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const root = path.resolve(__dirname, '..');
const sources = [
  'server/server.js',
  'server/lib/env.cjs',
  'server/lib/db.cjs',
  'server/lib/auth.cjs',
  'assets/js/app.js',
  'assets/js/data/systems.js'
];

let failed = false;
for (const f of sources) {
  try {
    execFileSync(process.execPath, ['--check', path.join(root, f)], { stdio: 'pipe' });
    console.log(`OK     ${f}`);
  } catch (err) {
    failed = true;
    console.error(`GAGAL  ${f}\n${err.stderr}`);
  }
}

const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
if (/\son[a-z]+\s*=/i.test(html) || /\sstyle\s*=/i.test(html)) {
  failed = true;
  console.error('GAGAL  index.html memakai handler inline atau style= (diblokir CSP)');
} else {
  console.log('OK     index.html tanpa handler inline');
}

if (failed) {
  console.error('\nBuild gagal.');
  process.exit(1);
}
console.log('\nBuild berhasil.');
