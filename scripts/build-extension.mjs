// Builds the Chrome extension's side panel (extension/src → extension/panel/): the same React components as the
// dashboard, bundled into the extension so its UI ships with it. Run by `pnpm build`; the extension download and the
// GitHub Pages zip include the result.
import { build } from 'esbuild';
import postcss from 'postcss';
import tailwind from '@tailwindcss/postcss';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'extension/panel');
mkdirSync(out, { recursive: true });

await build({
  entryPoints: [join(root, 'extension/src/panel.tsx')],
  outfile: join(out, 'app.js'),
  bundle: true, format: 'esm', target: 'chrome125', minify: true, legalComments: 'none',
  jsx: 'automatic', alias: { '@': root },
  define: { 'process.env.NODE_ENV': '"production"', 'process.env.NEXT_PUBLIC_BASE_PATH': '""', 'process.env.NEXT_PUBLIC_SITE_STATIC': '""' },
  logLevel: 'warning',
});

// the agent loop for Your Chrome, imported by the service worker (extension/background.js)
await build({
  entryPoints: [join(root, 'extension/src/agent.ts')],
  outfile: join(out, 'agent.js'),
  bundle: true, format: 'esm', target: 'chrome125', minify: true, legalComments: 'none',
  alias: { '@': root }, logLevel: 'warning',
});

const cssIn = join(root, 'extension/src/panel.css');
const css = await postcss([tailwind({ base: root })]).process(readFileSync(cssIn, 'utf8'), { from: cssIn });
writeFileSync(join(out, 'app.css'), css.css);
console.log('extension built: extension/panel/app.js, app.css, agent.js');
