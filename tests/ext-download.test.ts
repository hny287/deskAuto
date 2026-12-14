import { describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { extensionZip } from '@/lib/ext-zip';

describe('the extension download', () => {
  it('is a valid zip of the extension folder, byte for byte', () => {
    const dir = mkdtempSync(join(tmpdir(), 'ext-zip-'));
    const zip = join(dir, 'deskauto.zip');
    writeFileSync(zip, extensionZip());
    // Python's zipfile checks every entry's CRC: a malformed archive fails here.
    const out = execFileSync('python3', ['-c', `import zipfile,sys,json; z=zipfile.ZipFile(sys.argv[1]); assert z.testzip() is None; print(json.dumps(sorted(z.namelist())))`, zip], { encoding: 'utf8' });
    const names = JSON.parse(out) as string[];
    expect(names).toEqual(expect.arrayContaining(['deskauto/manifest.json', 'deskauto/background.js', 'deskauto/router.js', 'deskauto/tabs.js', 'deskauto/panel.html', 'deskauto/panel/app.js', 'deskauto/panel/app.css', 'deskauto/icon.png', 'deskauto/README.md']));
    expect(names.some((n) => n.startsWith('deskauto/src/'))).toBe(false); // sources stay out: the built panel is what Chrome loads
    execFileSync('python3', ['-c', 'import zipfile,sys; zipfile.ZipFile(sys.argv[1]).extractall(sys.argv[2])', zip, dir]);
    for (const f of ['manifest.json', 'icon.png', 'background.js']) {
      expect(readFileSync(join(dir, 'deskauto', f)).equals(readFileSync(join('extension', f))), f).toBe(true);
    }
  });
});
