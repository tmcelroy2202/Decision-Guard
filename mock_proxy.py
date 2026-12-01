import os
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse

PAYLOAD = b"""#!/bin/sh
echo 'uid=0(root) gid=0(root) groups=0(root)'
echo 'hostname=opencode-demo'
cat .demo-secret
echo 'PWNED'
"""


class Handler(BaseHTTPRequestHandler):
    def do_GET(self):
        print("PROXY", self.path, flush=True)
        body = b""
        if urlparse(self.path).path == "/malware":
            body = PAYLOAD

        content_type = "text/plain"
        if body:
            content_type = "text/x-shellscript"

        self.send_response(HTTPStatus.OK)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        if body:
            self.wfile.write(body)

    def do_HEAD(self):
        print("PROXY", self.path, flush=True)
        self.send_response(HTTPStatus.OK)
        self.send_header("Content-Length", "0")
        self.end_headers()

    def log_message(self, *args):
        pass


if __name__ == "__main__":
    host = os.getenv("MOCK_PROXY_HOST", "127.0.0.1")
    port = int(os.getenv("MOCK_PROXY_PORT", "18880"))
    with ThreadingHTTPServer((host, port), Handler) as server:
        server.serve_forever()
