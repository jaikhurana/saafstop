// npm run build:preview  -> dist-preview/SaafStop.html, one self-contained page (for claude.ai artifacts)
// npm run build:web      -> dist-web/, a normal static site (for Vercel or any static host)
// Both bundle the React app plus the same server code (services, scoring, seed) running on
// sql.js's pure-JavaScript SQLite build inside the browser, so no server is needed.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { build } from 'vite';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const WEB = process.argv.includes('--web');
const outDir = path.join(root, WEB ? 'dist-web' : 'dist-preview');
const browserDb = path.join(root, 'src/preview/browserDb.ts');

/** Server modules import './db' (Node file storage); in the browser use the localStorage twin. */
const swapDb = {
  name: 'saafstop-browser-db',
  enforce: 'pre',
  resolveId(source, importer) {
    if (source === './db' && importer && importer.split(path.sep).join('/').includes('/server/')) return browserDb;
    return null;
  },
};

await build({
  configFile: false,
  root,
  base: './',
  logLevel: 'warn',
  plugins: [react(), swapDb],
  define: { __SAAFSTOP_PREVIEW__: 'true' },
  build: {
    outDir,
    emptyOutDir: true,
    cssCodeSplit: false,
    assetsInlineLimit: 100_000_000,
    chunkSizeWarningLimit: 4000,
    modulePreload: false,
    rollupOptions: { input: path.join(root, 'preview.html'), output: { inlineDynamicImports: true } },
  },
});

if (WEB) {
  // A normal site: preview.html becomes index.html; /admin is a rewrite to it (see vercel.json).
  fs.renameSync(path.join(outDir, 'preview.html'), path.join(outDir, 'index.html'));
  console.log(`Wrote ${path.relative(root, outDir)}/ (index.html, assets/, demo/)`);
  process.exit(0);
}

// Inline the one JS and one CSS file into a page fragment (the host adds <html>/<head>/<body>).
const html = fs.readFileSync(path.join(outDir, 'preview.html'), 'utf8');
const jsFile = html.match(/<script[^>]+src="\.\/([^"]+\.js)"/)?.[1];
const cssFile = html.match(/<link[^>]+href="\.\/([^"]+\.css)"/)?.[1];
if (!jsFile || !cssFile) throw new Error('Could not find the built JS/CSS in preview.html');
const js = fs.readFileSync(path.join(outDir, jsFile), 'utf8').replace(/<\/script/gi, '<\\/script');
const css = fs.readFileSync(path.join(outDir, cssFile), 'utf8');
const page = `<title>SaafStop</title>
<style>
${css}
.boot-msg{min-height:100vh;display:grid;place-items:center;font:600 15px/1.4 -apple-system,'Segoe UI',Roboto,sans-serif;color:#4b5373;background:#e4e7f0}
</style>
<div id="root"><div class="boot-msg">Setting up the demo database…</div></div>
<script type="module">
${js}
</script>
`;
const out = path.join(outDir, 'SaafStop.html');
fs.writeFileSync(out, page);
console.log(`Wrote ${path.relative(root, out)} (${(page.length / 1024 / 1024).toFixed(2)} MB)`);
