import { execFile, spawn, type ChildProcess } from 'node:child_process';

export type ExecResult = { exitCode: number; stdout: Buffer; stderr: string };
export type ExecOptions = { user?: string; cwd?: string; timeoutMs?: number; env?: Record<string, string | undefined> };

// ponytail: docker CLI for exec (plain stdout/stderr, no stream demuxing); dockerode only for container lifecycle
export function execArgs(containerId: string, argv: string[], o: ExecOptions & { interactive?: boolean } = {}): string[] {
  const a = ['exec'];
  if (o.interactive) a.push('-i');
  a.push('-u', o.user ?? 'user');
  if (o.cwd) a.push('-w', o.cwd);
  for (const [k, v] of Object.entries(o.env ?? {})) if (v !== undefined) a.push('-e', `${k}=${v}`);
  return [...a, containerId, ...argv];
}

/** Run argv in the container and collect its output. Never rejects on a non-zero exit. */
export function dockerExec(containerId: string, argv: string[], o: ExecOptions = {}): Promise<ExecResult> {
  return new Promise((resolve, reject) => {
    execFile('docker', execArgs(containerId, argv, o),
      { encoding: 'buffer', maxBuffer: 64 * 1024 * 1024, timeout: o.timeoutMs },
      (err, stdout, stderr) => {
        const code = (err as { code?: unknown } | null)?.code;
        if (err && typeof code !== 'number') return reject(err);
        resolve({ exitCode: typeof code === 'number' ? code : 0, stdout, stderr: stderr.toString('utf8') });
      });
  });
}

/** Start a streaming `docker exec -i` for long-running processes. */
export function dockerSpawn(containerId: string, argv: string[], o: ExecOptions = {}): ChildProcess {
  return spawn('docker', execArgs(containerId, argv, { ...o, interactive: true }), { stdio: 'pipe' });
}
