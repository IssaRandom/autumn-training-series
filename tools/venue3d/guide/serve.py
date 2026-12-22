import http.server,functools
class S(http.server.ThreadingHTTPServer): request_queue_size=256
class H(http.server.SimpleHTTPRequestHandler):
    def log_message(self,*a): pass
    def end_headers(self): self.send_header('Cache-Control','no-cache'); super().end_headers()
S(('127.0.0.1',8826),functools.partial(H,directory='D:/bts-venue3d-sculta/autumn-training-series')).serve_forever()
