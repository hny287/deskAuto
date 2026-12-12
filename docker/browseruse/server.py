"""DeskAuto's local Browser Use server. One container; each DeskAuto session gets its own headless Chromium here,
and the browser-use agent runs on demand against that session's Chromium (one process per run, run.py).

  GET    /health
  POST   /browsers               {width, height}            -> {id, port}  (port: container port for its DevTools)
  DELETE /browsers/<id>
  POST   /browsers/<id>/run      {task, llm, maxSteps, timeout} -> {result, success, steps, errors} or {error}

Published on the host's 127.0.0.1 only (no authentication, like the Playwright server).
"""
import asyncio
import json
import os
import shutil
import subprocess
import sys
import threading
import time
import urllib.request
import uuid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

# One slot per browser (SLOTS = DeskAuto's MAX_BROWSER_SESSIONS). Each slot's port is published and forwards to its
# Chromium's DevTools on 127.0.0.1:(port + 10000).
PORTS = range(9300, 9300 + int(os.environ.get('SLOTS') or 30))
INNER = 10000
browsers: dict[str, dict] = {}
lock = threading.Lock()


async def _pipe(r, w):
    try:
        while data := await r.read(65536):
            w.write(data)
            await w.drain()
    except Exception:
        pass
    finally:
        w.close()


async def _forwarders():
    async def serve(port):
        async def handle(r, w):
            try:
                r2, w2 = await asyncio.open_connection('127.0.0.1', port + INNER)
            except OSError:
                w.close()
                return
            await asyncio.gather(_pipe(r, w2), _pipe(r2, w))
        await asyncio.start_server(handle, '0.0.0.0', port)
    for p in PORTS:
        await serve(p)
    await asyncio.Event().wait()

threading.Thread(target=lambda: asyncio.run(_forwarders()), daemon=True).start()


def launch(width: int, height: int) -> dict:
    with lock:
        used = {b['port'] for b in browsers.values()}
        port = next((p for p in PORTS if p not in used), None)
        if port is None:
            raise RuntimeError(f'All {len(PORTS)} local browsers are in use.')
        bid = uuid.uuid4().hex
        browsers[bid] = {'port': port, 'dir': f'/tmp/chromium-{bid}'}
    b = browsers[bid]
    b['proc'] = subprocess.Popen([
        'chromium', '--headless=new', '--no-sandbox', '--disable-dev-shm-usage', '--no-first-run', '--no-default-browser-check',
        f"--user-data-dir={b['dir']}", f'--remote-debugging-port={port + INNER}', '--remote-debugging-address=127.0.0.1',
        f'--window-size={width},{height}', 'about:blank',
    ], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    for _ in range(100):  # ready when DevTools answers
        try:
            urllib.request.urlopen(f'http://127.0.0.1:{port + INNER}/json/version', timeout=1).read()
            return {'id': bid, 'port': port}
        except Exception:
            if b['proc'].poll() is not None:
                break
            time.sleep(0.2)
    close(bid)
    raise RuntimeError('Chromium did not start.')


def close(bid: str) -> bool:
    with lock:
        b = browsers.pop(bid, None)
    if not b:
        return False
    if b.get('proc'):
        b['proc'].terminate()
        try:
            b['proc'].wait(5)
        except subprocess.TimeoutExpired:
            b['proc'].kill()
    shutil.rmtree(b['dir'], ignore_errors=True)
    return True


def run(bid: str, body: dict) -> dict:
    b = browsers.get(bid)
    if not b:
        return {'error': 'No such browser (it was closed).'}
    timeout = min(int(body.get('timeout') or 900), 3600)
    spec = {'task': body.get('task'), 'llm': body.get('llm') or {}, 'maxSteps': int(body.get('maxSteps') or 30),
            'timeout': timeout, 'cdp': f"http://127.0.0.1:{b['port'] + INNER}"}
    try:  # the model key travels on stdin, never on a command line
        p = subprocess.run([sys.executable, '/app/run.py'], input=json.dumps(spec), capture_output=True, text=True, timeout=timeout + 120)
    except subprocess.TimeoutExpired:
        return {'error': f'browser-use did not finish within {timeout} seconds.'}
    lines = [l for l in p.stdout.splitlines() if l.startswith('{')]
    if lines:
        return json.loads(lines[-1])
    tail = (p.stderr or '').strip().splitlines()[-3:]
    return {'error': 'browser-use stopped: ' + (' / '.join(tail) or f'exit {p.returncode}')}


class Handler(BaseHTTPRequestHandler):
    def _send(self, code: int, obj: dict):
        data = json.dumps(obj).encode()
        self.send_response(code)
        self.send_header('content-type', 'application/json')
        self.send_header('content-length', str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def _body(self) -> dict:
        n = int(self.headers.get('content-length') or 0)
        return json.loads(self.rfile.read(n) or b'{}') if n else {}

    def do_GET(self):
        if self.path == '/health':
            return self._send(200, {'ok': True, 'browsers': len(browsers)})
        self._send(404, {'error': 'not found'})

    def do_POST(self):
        parts = self.path.strip('/').split('/')
        try:
            if parts == ['browsers']:
                b = self._body()
                return self._send(200, launch(int(b.get('width') or 1920), int(b.get('height') or 1080)))
            if len(parts) == 3 and parts[0] == 'browsers' and parts[2] == 'run':
                return self._send(200, run(parts[1], self._body()))
        except Exception as e:  # noqa: BLE001
            return self._send(500, {'error': str(e)})
        self._send(404, {'error': 'not found'})

    def do_DELETE(self):
        parts = self.path.strip('/').split('/')
        if len(parts) == 2 and parts[0] == 'browsers':
            return self._send(200, {'closed': close(parts[1])})
        self._send(404, {'error': 'not found'})

    def log_message(self, *args):  # requests carry model keys in their bodies; log nothing per request
        pass


if __name__ == '__main__':
    print('Listening on 8000', flush=True)
    ThreadingHTTPServer(('0.0.0.0', 8000), Handler).serve_forever()
