"""Local exact release server. Mirrors the two supported Pages _headers rules."""
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import sys
import socket
root = Path(sys.argv[1]).resolve(strict=True)
# Test-only disconnect marker. All HTTP requests are refused while present.
marker = Path(sys.argv[2]) if len(sys.argv) == 3 else None
if marker:
    marker.unlink(missing_ok=True)
blocks = (root / "_headers").read_text().strip().split("\n\n")
rules = []
for block in blocks:
    lines = block.splitlines()
    path = lines.pop(0)
    if path not in ("/*", "/assets/v3/pdf-runtime/worker.js"):
        raise ValueError("Unexpected release header path")
    operations = []
    for line in lines:
        line = line.strip()
        if line.startswith("! "):
            operations.append((line[2:], None))
        else:
            name, value = line.split(":", 1)
            operations.append((name.strip(), value.strip()))
    rules.append((path, operations))
class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(root), **kwargs)
    def disconnected(self):
        if marker is not None and marker.exists():
            self.close_connection = True
            try:
                self.connection.shutdown(socket.SHUT_RDWR)
            except OSError:
                pass
            return True
        return False
    def do_GET(self):
        if not self.disconnected():
            super().do_GET()
    def do_HEAD(self):
        if not self.disconnected():
            super().do_HEAD()
    def end_headers(self):
        headers = {}
        for path, operations in rules:
            if path == "/*" or self.path.split("?", 1)[0] == path:
                for key, value in operations:
                    if value is None:
                        headers.pop(key, None)
                    else:
                        headers[key] = value
        for key, value in headers.items():
            self.send_header(key, value)
        super().end_headers()
    def list_directory(self, path):
        self.send_error(403)
        return None
ThreadingHTTPServer(("127.0.0.1", 8011), Handler).serve_forever()
