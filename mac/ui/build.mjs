// Builds DeskAuto for Mac's windows (mac/ui/src/windows/*.tsx and the hidden main web view) into mac/ui/dist/:
// one <name>.html + <name>.js per window, for WebKit on macOS 14 (Safari 17). Run by `pnpm build:mac-ui`.
import { build } from 'esbuild';
import { mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, basename } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '../..');
const out = join(here, 'dist');
mkdirSync(out, { recursive: true });

const windows = readdirSync(join(here, 'src/windows')).filter((f) => /\.tsx?$/.test(f) && !f.endsWith('.test.ts'));
await build({
  entryPoints: Object.fromEntries(windows.map((f) => [basename(f).replace(/\.tsx?$/, ''), join(here, 'src/windows', f)])),
  outdir: out, bundle: true, format: 'esm', target: 'safari17', minify: true, legalComments: 'none',
  jsx: 'automatic', alias: { '@': root }, logLevel: 'warning',
  define: { 'process.env.NODE_ENV': '"production"' },
});
for (const f of windows) {
  const name = basename(f).replace(/\.tsx?$/, '');
  writeFileSync(join(out, `${name}.html`), `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>DeskAuto</title>${name === 'main' ? '' : `<link rel="stylesheet" href="${name}.css">`}</head><body><div id="root"></div><script type="module" src="${name}.js"></script></body></html>`);
}
writeFileSync(join(out, 'index.html'), '<!doctype html><meta charset="utf-8"><script type="module" src="main.js"></script>');
