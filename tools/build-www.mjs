// Builds www/ for the native apps (Capacitor packages www/ inside the app).
// The website (app.thejesusbarn.org) keeps serving the repo root exactly as before.
import { rmSync, mkdirSync, cpSync, readFileSync, writeFileSync } from 'node:fs';
import { build } from 'esbuild';

rmSync('www', { recursive: true, force: true });
mkdirSync('www');
for (const f of ['app.js', 'config.js', 'manifest.webmanifest', 'img']) cpSync(f, `www/${f}`, { recursive: true });

// Native plugin bridge → www/native.js (firebase web SDK is never used in the apps)
await build({
  entryPoints: ['native/native.js'], bundle: true, format: 'iife', minify: true,
  target: ['safari15', 'chrome100'], outfile: 'www/native.js', external: ['firebase/*'], logLevel: 'warning',
});

// index.html: load native.js before app.js
const html = readFileSync('index.html', 'utf8');
if (!/<script[^>]+src="app\.js"/.test(html)) throw new Error('index.html: could not find the app.js script tag');
writeFileSync('www/index.html', html.replace(/(<script[^>]+src="app\.js")/, '<script src="native.js"></script>\n$1'));
console.log('www/ ready');
