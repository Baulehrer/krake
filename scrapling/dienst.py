"""KRAKE-Scrapling-Dienst: holt Metal-Archives-Seiten mit Chrome-Fingerabdruck (curl_cffi).
GET /hole?url=https://www.metal-archives.com/...  → Körper unverändert, MA-Status im Kopf X-MA-Status.
Nimmt ausschließlich MA-Adressen an (kein offener Proxy)."""
import logging, os
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlparse

from scrapling.fetchers import Fetcher

logging.getLogger("scrapling").setLevel(logging.WARNING)
PREFIX = "https://www.metal-archives.com/"
PORT = int(os.environ.get("PORT", "3100"))


class Dienst(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def antwort(self, status, body, typ="text/plain; charset=utf-8", ma_status=None):
        self.send_response(status)
        self.send_header("Content-Type", typ)
        self.send_header("Content-Length", str(len(body)))
        if ma_status is not None:
            self.send_header("X-MA-Status", str(ma_status))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        u = urlparse(self.path)
        if u.path == "/health":
            return self.antwort(200, b"ok")
        if u.path != "/hole":
            return self.antwort(404, b"unbekannt")
        url = (parse_qs(u.query).get("url") or [""])[0]
        if not url.startswith(PREFIX):
            return self.antwort(400, b"nur metal-archives.com")
        try:
            p = Fetcher.get(url, stealthy_headers=True, timeout=30)
            body = p.body if isinstance(p.body, (bytes, bytearray)) else str(p.body).encode("utf-8")
            typ = (p.headers or {}).get("content-type") or (p.headers or {}).get("Content-Type") or "text/html; charset=utf-8"
            self.antwort(200, bytes(body), typ, ma_status=p.status)
        except Exception as e:  # Netzfehler → 502, KRAKE wertet das als Fehler
            self.antwort(502, f"{type(e).__name__}: {e}".encode("utf-8"))


if __name__ == "__main__":
    ThreadingHTTPServer(("0.0.0.0", PORT), Dienst).serve_forever()
