"""Bide's optional "AI letters" service: POST /redraw with JSON
{"style": <PNG of one line, base64>, "style_text": "...", "text": "..."}  ->  image/png (64 px high).

Only used after the user agrees that the line is uploaded. Nothing is written to
disk or logged: the line image and its text stay in memory for the one request.

  python server.py                      # this machine only, port 8790 (8765 is Bide's own PDF engine)
  set BIDE_AI_TOKEN=<long random value>  (Windows; export on Linux/macOS)
  python server.py --host 0.0.0.0       # reachable by others: a token is then required
"""
import argparse
import base64
import io
import json
import os
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from PIL import Image
from common import load, redraw

LIMIT = 4_000_000  # bytes of JSON: a line image, not a page
p = argparse.ArgumentParser()
p.add_argument('--host', default='127.0.0.1')
p.add_argument('--port', type=int, default=8790)
p.add_argument('--origin', default='*', help="Bide's address, e.g. https://bide.example (default: any)")
args = p.parse_args()
TOKEN = os.environ.get('BIDE_AI_TOKEN', '')
if args.host not in ('127.0.0.1', 'localhost') and len(TOKEN) < 24:
    raise SystemExit('Set BIDE_AI_TOKEN (24+ characters) before opening the service to other machines.')
model, lock = load(), threading.Lock()


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *a):  # no request log: lines are the user's documents
        pass

    def head(self, code, kind='application/json'):
        self.send_response(code)
        self.send_header('Content-Type', kind)
        self.send_header('Access-Control-Allow-Origin', args.origin)
        self.send_header('Access-Control-Allow-Headers', 'Authorization, Content-Type')
        # Chrome lets a public page (Bide's site) call a server on this machine only when it says so.
        self.send_header('Access-Control-Allow-Private-Network', 'true')
        self.send_header('Cache-Control', 'no-store')
        self.end_headers()

    def fail(self, code, why):
        self.head(code)
        self.wfile.write(json.dumps({'error': why}).encode())

    def do_OPTIONS(self):
        self.head(204)

    def do_GET(self):
        self.head(200)
        self.wfile.write(json.dumps({'ok': True, 'service': 'bide-emuru'}).encode())

    def do_POST(self):
        if self.path != '/redraw':
            return self.fail(404, 'unknown path')
        if TOKEN and self.headers.get('Authorization') != 'Bearer ' + TOKEN:
            return self.fail(401, 'token required')
        size = int(self.headers.get('Content-Length') or 0)
        if not 0 < size <= LIMIT:
            return self.fail(413, 'one line image at most')
        try:
            body = json.loads(self.rfile.read(size))
            style = Image.open(io.BytesIO(base64.b64decode(body['style'])))
            style_text, text = str(body['style_text'])[:200], str(body['text'])[:200]
        except Exception:
            return self.fail(400, 'expected {style, style_text, text}')
        t = time.time()
        try:
            with lock:  # one line at a time on the GPU
                out = redraw(model, style, style_text, text)
            if out is None or out.width < 2:
                return self.fail(422, 'nothing drawn')
            buf = io.BytesIO()
            out.save(buf, 'PNG')
        except Exception as e:  # always an answer, never a dropped connection
            print(f'redraw failed: {type(e).__name__}', flush=True)
            return self.fail(500, 'the model failed on this line')
        self.head(200, 'image/png')
        self.wfile.write(buf.getvalue())
        print(f'redrew a line in {time.time() - t:.1f} s', flush=True)


print(f'Listening on http://{args.host}:{args.port}', flush=True)
ThreadingHTTPServer((args.host, args.port), Handler).serve_forever()
