"""Preview the site on this computer: python tools/serve.py [port]   (default 8900)

Use this, not `python -m http.server`: that one queues only 5 connections, so a page with ~18 files (the calendar) can
hang for good while the browser waits for a dropped one (24 Dec 2026: 5 of 8 calendar loads never finished).
"""
import functools, http.server, os, sys

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "autumn-training-series")


class Server(http.server.ThreadingHTTPServer):
    request_queue_size = 256
    daemon_threads = True


class Handler(http.server.SimpleHTTPRequestHandler):
    protocol_version = "HTTP/1.1"   # connections are reused

    def log_message(self, *a):
        pass

    def end_headers(self):
        self.send_header("Cache-Control", "no-cache")
        super().end_headers()


if __name__ == "__main__":
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8900
    print(f"http://127.0.0.1:{port}/", flush=True)
    Server(("127.0.0.1", port), functools.partial(Handler, directory=ROOT)).serve_forever()
