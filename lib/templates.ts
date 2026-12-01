/** Task templates with {{variables}}. Pure, so the browser uses the same rules as the server. */
const VAR = /\{\{\s*([\w-]+)\s*\}\}/g;

export function templateVars(body: string): string[] {
  return [...new Set([...body.matchAll(VAR)].map((m) => m[1]))];
}

export function renderTemplate(body: string, vars: Record<string, string>): string {
  return body.replace(VAR, (_, name: string) => {
    if (!vars[name]?.toString().trim()) throw Object.assign(new Error(`missing variable: ${name}`), { status: 400 });
    return vars[name];
  });
}
