import { describe, expect, it } from 'vitest';
import { isWriteTool } from '@/lib/integrations/write-tools';

describe('isWriteTool (ported from memlane)', () => {
  it('recognises tools that change things', () => {
    for (const n of ['fork_repository', 'create_issue', 'delete_file', 'issue_write', 'add_issue_comment', 'merge_pull_request', 'sendMessage']) expect(isWriteTool(n), n).toBe(true);
  });
  it('leaves read-only tools alone', () => {
    for (const n of ['get_me', 'list_branches', 'search_repositories', 'pull_request_read', 'read_wiki_contents', 'ask_question', 'query']) expect(isWriteTool(n), n).toBe(false);
  });
  it('lets server annotations win', () => {
    expect(isWriteTool('delete_file', { readOnlyHint: true })).toBe(false);
    expect(isWriteTool('get_thing', { readOnlyHint: false })).toBe(true);
  });
});
