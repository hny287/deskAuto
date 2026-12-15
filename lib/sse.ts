/** A minimal server-sent events parser for fetch streams (EventSource cannot send an Authorization header). */
export function parseSse(chunk: string, carry: string): { events: { id?: string; data: string }[]; carry: string } {
  const text = (carry + chunk).replace(/\r\n/g, '\n');
  const frames = text.split('\n\n');
  const rest = frames.pop() ?? '';
  const events: { id?: string; data: string }[] = [];
  for (const frame of frames) {
    let id: string | undefined;
    const data: string[] = [];
    for (const line of frame.split('\n')) {
      if (!line || line.startsWith(':')) continue;
      const i = line.indexOf(':');
      const field = i < 0 ? line : line.slice(0, i);
      const value = i < 0 ? '' : line.slice(i + 1).replace(/^ /, '');
      if (field === 'id') id = value;
      else if (field === 'data') data.push(value);
    }
    if (data.length) events.push({ ...(id !== undefined ? { id } : {}), data: data.join('\n') });
  }
  return { events, carry: rest };
}
