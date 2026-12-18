/**
 * Instant commands (spec 7): short, unambiguous requests run in milliseconds with no model, through the same tools,
 * guard and mode. Anything with "and", "then" or other punctuation goes to the model.
 */
export type Call = { name: string; args: Record<string, unknown> };
export type Front = { app: string; browser: boolean };

const KEYS: Record<string, string> = {
  'next tab': 'ctrl+tab', 'previous tab': 'ctrl+shift+tab', 'new tab': 'cmd+t', 'close tab': 'cmd+w', 'zoom in': 'cmd+=', 'zoom out': 'cmd+-',
  'actual size': 'cmd+0', undo: 'cmd+z', redo: 'cmd+shift+z', 'select all': 'cmd+a', copy: 'cmd+c', paste: 'cmd+v', save: 'cmd+s',
};
const BROWSER: Record<string, string> = { back: 'cmd+[', 'go back': 'cmd+[', forward: 'cmd+]', 'go forward': 'cmd+]', reload: 'cmd+r', refresh: 'cmd+r' };

export function parseInstant(text: string, front: Front, last?: Call[]): Call[] | null {
  const t = text.trim().replace(/[.!]+$/, '').trim();
  if (!t || /[,;:?]/.test(t) || /\b(and|then|after|before)\b/i.test(t)) return null;
  const s = t.toLowerCase();
  if (s === 'again' || s === 'do that again' || s === 'once more') return last?.length ? last : null;
  if (s === 'a little more' || s === 'a bit more') {
    const scroll = last?.length === 1 && last[0].name === 'mac_scroll' ? last[0] : null;
    return scroll ? [{ name: 'mac_scroll', args: { ...scroll.args, amount: Math.max(1, Math.round(Number(scroll.args.amount ?? 5) / 2)) } }] : null;
  }
  const scroll = /^scroll (up|down|left|right)(?: (\d{1,2}))?$/.exec(s);
  if (scroll) return [{ name: 'mac_scroll', args: { direction: scroll[1], amount: scroll[2] ? Number(scroll[2]) : 5 } }];
  if (KEYS[s]) return [{ name: 'mac_keys', args: { keys: KEYS[s] } }];
  const press = /^press ([a-z0-9+=\-[\]]+)$/.exec(s);
  if (press) return [{ name: 'mac_keys', args: { keys: press[1] } }];
  const open = /^(?:open|switch to|go to) ([\p{L}\p{N} ]{1,40})$/iu.exec(t);
  if (open && !/\s(?:the|a|my)\s/i.test(` ${open[1]} `)) return [{ name: 'mac_open', args: { app: open[1].trim() } }];
  if (front.browser) {
    if (BROWSER[s]) return [{ name: 'mac_keys', args: { keys: BROWSER[s] } }];
    const find = /^find (.{1,60})$/i.exec(t);
    if (find) return [{ name: 'mac_keys', args: { keys: 'cmd+f' } }, { name: 'mac_type', args: { text: find[1] } }];
  }
  return null;
}
