import { execFileSync } from "node:child_process";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const sh = (...a: string[]) => execFileSync("docker", a, { encoding: "utf8" }).trim();
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function poll<T>(fn: () => Promise<T>, ms = 20000): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    try {
      return await fn();
    } catch (e) {
      if (Date.now() > end) throw e;
      await sleep(500);
    }
  }
}

describe.skipIf(!process.env.DOCKER_TESTS)("cua-desktop image", () => {
  let id = "";
  const port = (p: number) => sh("port", id, String(p)).split("\n")[0].replace("0.0.0.0", "127.0.0.1");

  beforeAll(() => {
    sh("build", "-t", "cua-desktop:latest", "docker/desktop");
    id = sh(
      "run", "-d", "--security-opt", "no-new-privileges", "--cap-drop", "ALL",
      "--memory", "1536m", "--cpus", "2", "--pids-limit", "512", "--shm-size", "1g",
      "-e", "VNC_PASSWORD=t", "-p", "127.0.0.1::6080", "-p", "127.0.0.1::9222",
      "cua-desktop:latest",
    );
  }, 600_000);

  afterAll(() => {
    if (id) sh("rm", "-f", id);
  });

  it("serves noVNC, CDP and a 1920x1080 Ubuntu GNOME desktop", async () => {
    const vnc = await poll(async () => {
      const r = await fetch(`http://${port(6080)}/vnc.html`);
      if (r.status !== 200) throw new Error(String(r.status));
      return r;
    });
    expect(vnc.status).toBe(200);
    const ver = await poll(async () => (await fetch(`http://${port(9222)}/json/version`)).json());
    expect(ver.Browser).toContain("Chrome");
    expect(sh("exec", "-u", "user", id, "xdotool", "getdisplaygeometry")).toBe("1920 1080");
  }, 60_000);
});
