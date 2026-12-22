// Builds www/: what Vercel serves at app.thejesusbarn.org (the phone apps load that live site,
// so app changes go out with a normal push), plus offline.html, the page the apps show with no connection.
import { rmSync, mkdirSync, cpSync, readFileSync, writeFileSync } from 'node:fs';
import { build } from 'esbuild';

rmSync('www', { recursive: true, force: true });
mkdirSync('www');
for (const f of ['app.js', 'config.js', 'sw.js', 'manifest.webmanifest', 'img', 'native/offline.html']) cpSync(f, `www/${f.split('/').pop()}`, { recursive: true });

// Native plugin bridge → www/native.js (firebase web SDK is never used in the apps)
await build({
  entryPoints: ['native/native.js'], bundle: true, format: 'iife', minify: true,
  target: ['safari15', 'chrome100'], outfile: 'www/native.js', external: ['firebase/*'], logLevel: 'warning',
});

// index.html: load native.js before app.js
const html = readFileSync('index.html', 'utf8');
if (!/<script[^>]+src="app\.js"/.test(html)) throw new Error('index.html: could not find the app.js script tag');
writeFileSync('www/index.html', html.replace(/(<script[^>]+src="app\.js")/, '<script src="native.js"></script>\n$1'));
cpSync('img/logo.png', 'www/logo.png'); // for offline.html
console.log('www/ ready');
