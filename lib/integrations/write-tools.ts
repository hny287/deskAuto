// Ported verbatim from memlane packages/agents/src/connectors.ts.

/** verbs that change something wherever they appear in a tool name */
const WRITE_ANYWHERE = new Set(['create', 'update', 'delete', 'remove', 'merge', 'push', 'fork', 'write', 'edit', 'upload',
  'send', 'submit', 'close', 'archive', 'deploy', 'publish', 'execute', 'insert', 'transfer', 'cancel', 'trigger', 'dispatch', 'upsert', 'drop']);
/** verbs that change something when they lead the name ("add_comment", not "pull_request_read") */
const WRITE_FIRST = new Set(['add', 'set', 'post', 'put', 'patch', 'move', 'rename', 'run', 'assign', 'unassign', 'approve', 'request',
  'resolve', 'mark', 'enable', 'disable', 'comment', 'reply', 'react', 'star', 'unstar', 'follow', 'unfollow', 'invite', 'lock', 'unlock', 'reopen', 'dismiss', 'manage']);

/**
 * Does calling this tool change something? The server's own annotations win;
 * otherwise the name decides, erring towards asking.
 */
export function isWriteTool(name: string, annotations?: { readOnlyHint?: boolean; destructiveHint?: boolean }): boolean {
  if (annotations?.readOnlyHint === true) return false;
  if (annotations?.readOnlyHint === false || annotations?.destructiveHint === true) return true;
  const words = name.split(/[_\-.]|(?=[A-Z])/).filter(Boolean).map((w) => w.toLowerCase());
  return words.some((w) => WRITE_ANYWHERE.has(w)) || WRITE_FIRST.has(words[0] ?? '');
}
