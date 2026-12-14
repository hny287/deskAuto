import { describe, expect, it } from 'vitest';
import { parseSse } from '@/lib/sse';

describe('reading server-sent events from a fetch stream', () => {
  it('splits frames, keeps ids, and carries a partial frame to the next chunk', () => {
    const a = parseSse('id: 1\ndata: {"a":1}\n\nid: 2\ndata: {"b"', '');
    expect(a.events).toEqual([{ id: '1', data: '{"a":1}' }]);
    const b = parseSse(':2}\n\n', a.carry);
    expect(b.events).toEqual([{ id: '2', data: '{"b":2}' }]);
    expect(b.carry).toBe('');
  });

  it('ignores comments and heartbeats, joins multi-line data, accepts CRLF', () => {
    const r = parseSse(': ping\n\ndata: line one\r\ndata: line two\r\n\r\n', '');
    expect(r.events).toEqual([{ data: 'line one\nline two' }]);
  });
});
