/**
 * Text match (System 1 spec 4.2, step 2): rank the window's element lines against a step's target in code. One clear
 * winner whose role fits the action is used with no model call.
 */
export type Ranked = { line: string; id: string; score: number; fits: boolean };

const ROLES: Record<'click' | 'type' | 'select', string[]> = {
  click: ['button', 'link', 'menu item', 'menu', 'menu button', 'checkbox', 'switch', 'radio button', 'tab', 'row', 'disclosure', 'segment', 'pop up button', 'cell'],
  type: ['text field', 'text area', 'search field', 'combo box', 'date field'],
  select: ['pop up button', 'combo box', 'menu button'],
};
const FILLER = new Set(['the', 'a', 'an', 'on', 'in', 'to', 'of', 'button', 'field', 'box', 'link', 'menu', 'item', 'tab', 'icon', 'option', 'called', 'named', 'labelled', 'labeled']);
const LINE = /^\*?\[(\d+)\]\s+(.+?)(?:\s+"((?:[^"\\]|\\.)*)")?(?:\s+=\s+"[^"]*")?(?:\s+\(.*\))?$/;

const words = (s: string) => s.toLowerCase().replace(/[…"“”'’]/g, ' ').split(/[^\p{L}\p{N}]+/u).filter((w) => w && !FILLER.has(w));

function nameScore(target: string, name: string): number {
  const t = words(target), n = words(name);
  if (!t.length || !n.length) return 0;
  if (t.join(' ') === n.join(' ')) return 1;
  const hit = t.filter((w) => n.includes(w)).length;
  const covered = hit / t.length;
  const extra = (n.length - hit) / n.length;
  return Math.max(0, 0.85 * covered - 0.25 * extra);
}

/** Lines ranked best first. Roles that fit the action get a bonus; ones that do not are pushed down. */
export function rank(target: string, lines: string[], action: 'click' | 'type' | 'select'): Ranked[] {
  const fit = ROLES[action];
  const wantRole = fit.find((r) => target.toLowerCase().includes(r));
  return lines
    .map((line) => {
      const m = LINE.exec(line.trim());
      if (!m) return null;
      const [, id, role, name = ''] = m;
      const fits = fit.includes(role);
      let score = nameScore(target, name);
      score = fits ? Math.min(1, score + (wantRole === role ? 0.05 : 0)) : score * 0.5;
      return { line, id, score, fits };
    })
    .filter((r): r is Ranked => r !== null)
    .sort((a, b) => b.score - a.score);
}

/** The top line's id when it is clearly the one: score ≥ 0.75, at least 0.2 above the next, and a fitting role. */
export function clearWinner(r: Ranked[]): string | null {
  const [a, b] = r;
  if (!a || !a.fits || a.score < 0.75) return null;
  if (b && a.score - b.score < 0.2) return null;
  return a.id;
}
