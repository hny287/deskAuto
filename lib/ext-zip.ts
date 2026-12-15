/**
 * The Chrome extension (extension/ in this repo) as a .zip, so each self-hosted DeskAuto offers its own copy
 * (Account → Chrome extension). Files are stored uncompressed under deskauto/: a few small files, no zip library.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { crc32 } from 'node:zlib';

export function extensionZip(dir = join(process.cwd(), 'extension')): Buffer {
  // every file, sub-folders included (the built side panel is in panel/); the panel's sources (src/) stay out
  const files = (readdirSync(dir, { recursive: true, withFileTypes: true }) as import('node:fs').Dirent[])
    .filter((f) => f.isFile())
    .map((f) => join(f.parentPath, f.name).slice(dir.length + 1).split('\\').join('/'))
    .filter((f) => !f.startsWith('src/'))
    .sort();
  const local: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  for (const f of files) {
    const data = readFileSync(join(dir, f));
    const name = Buffer.from(`deskauto/${f}`);
    const crc = crc32(data);
    // ponytail: stored (method 0), no zip64: fine for an extension of a few dozen KB
    const head = (sig: number, extra: number) => {
      const h = Buffer.alloc(extra);
      h.writeUInt32LE(sig, 0);
      return h;
    };
    const l = head(0x04034b50, 30);
    l.writeUInt16LE(20, 4); l.writeUInt16LE(0x0800, 6); l.writeUInt16LE(0, 8); // version, UTF-8 names, stored
    l.writeUInt32LE(crc, 14); l.writeUInt32LE(data.length, 18); l.writeUInt32LE(data.length, 22); l.writeUInt16LE(name.length, 26);
    const c = head(0x02014b50, 46);
    c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6); c.writeUInt16LE(0x0800, 8);
    c.writeUInt32LE(crc, 16); c.writeUInt32LE(data.length, 20); c.writeUInt32LE(data.length, 24); c.writeUInt16LE(name.length, 28);
    c.writeUInt32LE(offset, 42);
    local.push(l, name, data);
    central.push(c, name);
    offset += l.length + name.length + data.length;
  }
  const cd = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...local, cd, end]);
}
