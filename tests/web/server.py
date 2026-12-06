import http.server, sys, urllib.parse, os
ROOT = sys.argv[1]
RSS = """<?xml version="1.0"?><rss version="2.0"><channel><title>t</title>
<item><title>Nota buena</title><link>https://variety.com/2026/film/news/buena</link><pubDate>Sat, 05 Dec 2026 20:00:00 GMT</pubDate><description>&lt;img src="https://example.com/a.jpg"&gt; Resumen</description></item>
<item><title>Nota maliciosa</title><link>javascript:alert(document.domain)</link><pubDate>Sat, 05 Dec 2026 19:00:00 GMT</pubDate><description>&lt;img src=x onerror=alert(1)&gt;&lt;script&gt;alert(2)&lt;/script&gt;texto</description></item>
<item><title>Fecha rota</title><link>https://deadline.com/x</link><pubDate>no es fecha</pubDate><description>x</description></item>
</channel></rss>"""
class H(http.server.SimpleHTTPRequestHandler):
    def __init__(s,*a,**k): super().__init__(*a, directory=ROOT, **k)
    def log_message(s,*a): pass
    def do_GET(s):
        if s.path.startswith('/proxy'):
            u = urllib.parse.parse_qs(urllib.parse.urlparse(s.path).query).get('u',[''])[0]
            if any(d in u for d in ['variety.com/v/film/feed','sensacine.com']):
                b=RSS.encode(); s.send_response(200); s.send_header('Content-Type','application/xml; charset=utf-8')
            else:
                b=b'La fuente no respondio'; s.send_response(502); s.send_header('Content-Type','text/plain')
            s.send_header('Content-Length',str(len(b))); s.end_headers(); s.wfile.write(b); return
        return super().do_GET()
http.server.ThreadingHTTPServer(('127.0.0.1', 8765), H).serve_forever()
