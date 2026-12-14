import { route } from '@/lib/http';
import { extensionZip } from '@/lib/ext-zip';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** This server's copy of the DeskAuto Chrome extension (unzip, then Load unpacked in chrome://extensions). Public: it is open-source code. */
export const GET = route(async () => {
  return new Response(new Uint8Array(extensionZip()), {
    headers: { 'content-type': 'application/zip', 'content-disposition': 'attachment; filename="deskauto-chrome-extension.zip"', 'cache-control': 'no-store' },
  });
});
