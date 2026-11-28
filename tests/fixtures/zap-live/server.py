"""Local-only HTTP target for exercising the actual Docker ZAP runner."""
from http.server import BaseHTTPRequestHandler, HTTPServer


class Target(BaseHTTPRequestHandler):
    def do_GET(self):
        if self.path == "/robots.txt":
            body = b"User-agent: *\nDisallow:\n"
            content_type = "text/plain"
        else:
            body = b"<!doctype html><html><head><title>HTQLHDK local scan fixture</title></head><body><h1>Local ZAP test</h1><a href='/details'>Details</a><p>No user data is present.</p></body></html>"
            content_type = "text/html; charset=utf-8"
        self.send_response(200)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        # Deliberately incomplete security headers/cookie flags for passive alerts.
        self.send_header("Set-Cookie", "fixture=value; Path=/")
        self.end_headers()
        self.wfile.write(body)


HTTPServer(("0.0.0.0", 8080), Target).serve_forever()
