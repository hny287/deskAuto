import { describe, expect, it } from 'vitest';
import { assertPublicUrl, isPrivateAddress } from '@/lib/integrations/web';

describe('address guard (ported from memlane)', () => {
  it('recognises internal addresses', () => {
    for (const ip of ['127.0.0.1', '10.1.2.3', '172.16.0.1', '172.31.255.255', '192.168.1.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '::1', 'fd00::1', 'fe80::1', '::ffff:127.0.0.1']) expect(isPrivateAddress(ip), ip).toBe(true);
    for (const ip of ['8.8.8.8', '1.1.1.1', '172.32.0.1', '2606:4700:4700::1111']) expect(isPrivateAddress(ip), ip).toBe(false);
  });
  it('refuses anything that is not a public web address', async () => {
    for (const url of ['http://localhost:5432/', 'http://127.0.0.1/', 'http://169.254.169.254/latest/meta-data/', 'http://10.0.0.5/', 'http://[::1]/',
      'file:///etc/passwd', 'ftp://example.com/', 'http://user:pass@example.com/', 'http://example.com:5432/', 'http://metadata.google.internal/']) {
      await expect(assertPublicUrl(url), url).rejects.toThrow();
    }
  });
  it('allows private addresses only when ALLOW_PRIVATE_NETWORK=true', async () => {
    process.env.ALLOW_PRIVATE_NETWORK = 'true';
    try { expect((await assertPublicUrl('http://127.0.0.1:8080/x')).port).toBe('8080'); }
    finally { delete process.env.ALLOW_PRIVATE_NETWORK; }
  });
});
