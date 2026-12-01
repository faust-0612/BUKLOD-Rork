// Official owner-approved BUKLOD Connect branding, 2026-12-01.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');
const ROOT = path.resolve(__dirname, '..');
const ASSET_DIR = path.join(ROOT, 'assets', 'connect');
const EXPECTED = Object.freeze({
  "app-icon.png": "0fc2ea44f55379986c3e89b9245ebafa7db422edbfaa5a9c33967cc1b016d9c8",
  "adaptive-icon.png": "92e7447a5795eaf88d3e6c90b972687b5bac0b02f606d161a191431e29e80c36",
  "web-icon-192.png": "cc7b9652f6a6819762b3eb7b1f619ffe8e4bd595b9c7ee6990cd311b1741074f",
  "web-icon-512.png": "355e1163e9d7727e285423ccc19b40316b567109e468dcecf89def16e571cf67"
});
function verifyAssets() {
  for (const [name, expected] of Object.entries(EXPECTED)) {
    const file = path.join(ASSET_DIR, name);
    if (!fs.existsSync(file)) throw new Error('Official Connect branding missing: ' + name + '; install owner asset pack before building.');
    const actual = crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
    if (actual !== expected) throw new Error('Official Connect branding mismatch: ' + name + '; install owner asset pack before building.');
  }
}
function htmlFiles(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const file = path.join(dir, entry.name);
    return entry.isDirectory() ? htmlFiles(file) : (entry.isFile() && /\.html$/i.test(file) ? [file] : []);
  });
}
function brandWebOutput(dir) {
  verifyAssets();
  if (!fs.existsSync(path.join(dir, 'index.html'))) throw new Error('Connect web export missing index.html');
  for (const size of [192,512]) {
    fs.copyFileSync(path.join(ASSET_DIR, 'web-icon-' + size + '.png'), path.join(dir, 'buklod-connect-' + size + '.png'));
  }
  const manifest = {
    id: '/', name: 'BUKLOD Connect', short_name: 'Connect',
    description: 'BUKLOD Connect messaging and calling',
    start_url: '/', scope: '/', display: 'standalone',
    background_color: '#00180B', theme_color: '#00180B',
    icons: [192,512].map(size => ({
      src: '/buklod-connect-' + size + '.png', sizes: size + 'x' + size, type: 'image/png', purpose: 'any'
    }))
  };
  fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
  const links = '<title>BUKLOD Connect</title>\n<link rel="manifest" href="/manifest.json">\n<link rel="icon" type="image/png" href="/buklod-connect-512.png">\n<link rel="apple-touch-icon" href="/buklod-connect-192.png">';
  for (const file of htmlFiles(dir)) {
    let html = fs.readFileSync(file, 'utf8');
    if (!/<\/head\s*>/i.test(html)) throw new Error('Missing head in ' + file);
    html = html.replace(/<title\b[^>]*>[\s\S]*?<\/title\s*>/gi, '')
      .replace(/<link\b[^>]*>/gi, tag => /\brel\s*=\s*["'](?:manifest|(?:shortcut\s+)?icon|apple-touch-icon(?:-precomposed)?)["']/i.test(tag) ? '' : tag)
      .replace(/<\/head\s*>/i, links + '\n</head>');
    if (/rel=["'](?:icon|apple-touch-icon)["'][^>]*buklod-brand-r2/i.test(html)) throw new Error('Main icon leaked into Connect web shell');
    fs.writeFileSync(file, html);
  }
}
function buildWeb() {
  verifyAssets();
  const profile = require('../eas.json').build['connect-production'];
  const dir = path.join(ROOT, 'dist-connect');
  const env = { ...process.env, ...profile.env, BUKLOD_WEB_OUTPUT: 'single' };
  const result = spawnSync(process.platform === 'win32' ? 'npx.cmd' : 'npx', ['--no-install','expo','export','--platform','web','--output-dir','dist-connect'], { cwd: ROOT, env, stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error('Connect web export failed: ' + result.status);
  brandWebOutput(dir);
  console.log('CONNECT_WEB_BRANDING_PASS: ' + dir);
}
module.exports = { verifyAssets, brandWebOutput, buildWeb };
if (require.main === module) {
  const command = process.argv[2];
  if (command === '--check') { verifyAssets(); console.log('CONNECT_OFFICIAL_BRANDING_PASS'); }
  else if (command === '--web') buildWeb();
  else throw new Error('Use --check or --web');
}
