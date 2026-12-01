// Pure xdotool argument builders. The sandbox runs `xdotool <args>` in the container.

const KEYS: Record<string, string> = {
  enter: 'Return', return: 'Return', esc: 'Escape', escape: 'Escape',
  cmd: 'super', meta: 'super', win: 'super', super: 'super',
  ctrl: 'ctrl', control: 'ctrl', alt: 'alt', option: 'alt', shift: 'shift',
  backspace: 'BackSpace', delete: 'Delete', del: 'Delete', tab: 'Tab', space: 'space',
  pageup: 'Prior', pagedown: 'Next', home: 'Home', end: 'End', insert: 'Insert',
  up: 'Up', down: 'Down', left: 'Left', right: 'Right',
  arrowup: 'Up', arrowdown: 'Down', arrowleft: 'Left', arrowright: 'Right',
};

export function keyName(k: string): string {
  return KEYS[k.toLowerCase()] ?? k;
}

export function pressArgs(key: string | string[]): string[] {
  const keys = Array.isArray(key) ? key : [key];
  return ['key', '--clearmodifiers', keys.map(keyName).join('+')];
}

export function scrollArgs(dir: 'up' | 'down', amount: number): string[] {
  return ['click', '--repeat', String(Math.max(1, Math.round(amount))), dir === 'up' ? '4' : '5'];
}

type P = { x: number; y: number };
export function dragArgs(from: P, to: P): string[] {
  return ['mousemove', String(from.x), String(from.y), 'mousedown', '1', 'mousemove', String(to.x), String(to.y), 'mouseup', '1'];
}

/** xdotool type reading from stdin: the text never appears in a command line (ps, /proc, docker events). */
export function typeArgs(): string[] {
  return ['type', '--delay', '12', '--file', '-'];
}
