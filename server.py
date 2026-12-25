"""Serve Classic and AR from one local server with a shared NEO color stream."""
import argparse
import importlib
import json
import os
import sys
import threading
import time
import webbrowser
from contextlib import closing
from http.client import HTTPConnection, HTTPException
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit, parse_qs

ROOT = Path(__file__).resolve().parent
SITE = ROOT / "site"
DEFAULT_SDK = os.environ.get("NEO_SDK")
IDLE = 5.0
APP_ID = "robobaton-neo-christmas-v1"
PAGES = {
    "/": "classic/index.html",
    "/classic": "classic/index.html",
    "/classic/": "classic/index.html",
    "/ar": "ar/index.html",
    "/ar/": "ar/index.html",
}


def device_from_sdk(path, address):
    for directory in ((path / "SDK" / "python", path) if path else ()):
        if (directory / "robobaton_sdk" / "__init__.py").is_file():
            sys.path.insert(0, str(directory))
            break
    try:
        sdk = importlib.import_module("robobaton_sdk")
    except ImportError:
        print("NEO | SDK not found. Starting the keyboard demo. Install the NEO SDK or use --sdk for camera input.", flush=True)
        return None
    return sdk.Device(address)


def color_config(device, settings=None):
    # Current firmware adds available_fps/supported_fps to GET and POST responses.
    # The SDK's older strict config checker does not accept these extra fields.
    with closing(device.connection(timeout=6)) as conn:
        if settings is None:
            conn.request("GET", "/api/color/config")
        else:
            conn.request("POST", "/api/color/config", json.dumps(settings),
                         {"Content-Type": "application/json"})
        with conn.getresponse() as response:
            data = response.read(4097)
            if response.status != 200 or len(data) > 4096:
                raise RuntimeError("Color config HTTP %s | %s" %
                                   (response.status, data[:160].decode(errors="replace")))
            return json.loads(data)


def prepare_fps(device, fps):
    if not fps:
        return
    current = color_config(device)
    if current["fps"] == fps:
        return
    available = current.get("available_fps")
    if available is not None and fps not in available:
        print(f"NEO | {fps} fps is unavailable. Keeping {current['fps']} fps. "
              f"Available frame rates: {available or 'none reported'}.", flush=True)
        return
    setting = "quality" if current["codec"] == "mjpeg" else "bitrate_kbps"
    actual = color_config(device, {"codec": current["codec"], "fps": fps, setting: current[setting]})
    if actual.get("fps") != fps:
        print(f"NEO | Requested {fps} fps. Camera set to {actual.get('fps')} fps.", flush=True)


def jpeg_frames(device, fps):
    """Set the requested rate only before subscribing and preserve codec and quality."""
    prepare_fps(device, fps)
    with closing(device.observe(["color"])) as stream:
        decoder = None
        config = None
        for name, _, _, msg in stream:
            if name == "control" and msg.get("type") == "metadata":
                config = msg["config"]
                codec = config["codec"]
                print("NEO | {} x {} | {} | {} fps".format(
                    config["width"], config["height"], codec, config["fps"]), flush=True)
                if codec != "mjpeg":
                    try:
                        import av
                    except ImportError as exc:
                        raise RuntimeError("NEED_PYAV") from exc
                    from fractions import Fraction
                    decoder = av.CodecContext.create("hevc" if codec == "h265" else "h264", "r")
                    encoder = av.CodecContext.create("mjpeg", "w")
                    encoder.width, encoder.height = config["width"], config["height"]
                    encoder.pix_fmt = "yuvj420p"
                    encoder.time_base = Fraction(1, config["fps"])
            elif name == "color" and config:
                if decoder is None:
                    yield bytes(msg["data"]), config
                else:
                    for frame in decoder.decode(av.Packet(msg["data"])):
                        for packet in encoder.encode(frame):
                            yield bytes(packet), config
        raise ConnectionError("stream ended")


def error_detail(exc):
    # Windows can localize error descriptions. Keep a machine-readable code
    # alongside our English instructions even when the OS language differs.
    code = getattr(exc, "winerror", None)
    if code is not None:
        return f"{type(exc).__name__} (WinError {code})"
    detail = str(exc).strip()
    return detail[:180] if detail and detail.isascii() else type(exc).__name__


class FrameSource:
    """Share exactly one subscription. Keep only the newest image in memory."""
    def __init__(self, device, fps=30):
        self.device = device
        self.fps = fps
        self.condition = threading.Condition()
        self.running = False
        self.last_request = 0.0
        self.modified = 0.0
        self.seq = 0
        self.frame = None
        self.state = "connecting"

    def read(self, previous):
        if self.device is None:
            return None, "sdk", 0
        with self.condition:
            self.last_request = time.monotonic()
            if not self.running:
                self.running = True
                self.state = "connecting"
                threading.Thread(target=self.subscribe, daemon=True).start()
            self.condition.wait_for(
                lambda: self.seq != previous and self.frame and time.monotonic() - self.modified < 2
                or self.state not in ("connecting", "live"), timeout=1.6)
            if self.frame and self.seq != previous and time.monotonic() - self.modified < 2:
                return self.frame, self.state, self.seq
            return None, self.state if self.state != "live" else "waiting", self.seq

    def subscribe(self):
        try:
            while time.monotonic() - self.last_request < IDLE:
                try:
                    with closing(jpeg_frames(self.device, self.fps)) as feed:
                        for jpeg, cfg in feed:
                            with self.condition:
                                self.modified = time.monotonic()
                                if self.modified - self.last_request > IDLE:
                                    return
                                self.frame = (jpeg, cfg)
                                self.seq += 1
                                self.state = "live"
                                self.condition.notify_all()
                except Exception as exc:
                    msg = str(exc)
                    status = ("occupied" if "CONFLICT" in msg else "codec" if
                              "NEED_PYAV" in msg else "offline")
                    with self.condition:
                        if self.state != status:
                            if status == "occupied":
                                print("NEO | Camera in use. Close other apps using NEO. Retrying...", flush=True)
                            elif status == "codec":
                                print("NEO | H.264 and H.265 require PyAV. Run python -m pip install av and restart.", flush=True)
                            else:
                                print(f"NEO | Camera offline. Check the connection. Retrying... ({error_detail(exc)})", flush=True)
                        self.frame, self.state = None, status
                        self.condition.notify_all()
                    time.sleep(1.6)
        finally:
            with self.condition:
                self.frame, self.state, self.running = None, "connecting", False
                self.condition.notify_all()


MIME = {".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8",
        ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8",
        ".json": "application/json", ".svg": "image/svg+xml", ".wasm": "application/wasm",
        ".task": "application/octet-stream", ".txt": "text/plain; charset=utf-8"}


class LocalServer(ThreadingHTTPServer):
    # On Windows SO_REUSEADDR can let a second launch steal the listening port.
    allow_reuse_address = (sys.platform != "win32")


class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    disable_nagle_algorithm = True

    def log_message(self, *_):
        pass

    def deliver(self, body, media, headers=None):
        self.send_response(200)
        self.send_header("Content-Type", media)
        self.send_header("Cache-Control", "no-store" if "/vendor/" not in self.path else "private, max-age=3600")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Cross-Origin-Resource-Policy", "same-origin")
        self.send_header("X-Frame-Options", "DENY")
        self.send_header("Permissions-Policy", "camera=(), microphone=()")
        if media.startswith("text/html"):
            self.send_header("Content-Security-Policy", "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; worker-src 'self' blob:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'")
        for k, v in (headers or {}).items():
            self.send_header(k, str(v))
        self.end_headers()
        self.wfile.write(body)

    def data(self, **data):
        self.deliver(json.dumps(data).encode("utf8"), "application/json")

    def handle(self):
        # A browser may close an idle keep-alive connection during a reload.
        try:
            super().handle()
        except (ConnectionResetError, ConnectionAbortedError, BrokenPipeError, TimeoutError):
            self.close_connection = True

    def do_POST(self):
        # Accept a bounded, uncompressed preview only from this local page.
        self.close_connection = True
        host = self.headers.get('Host', '')
        port = self.server.server_port
        mode = self.headers.get('X-NEO-Mode', 'classic')
        if (self.path != '/api/hand' or host not in (f'127.0.0.1:{port}', f'localhost:{port}')
                or mode not in ('classic', 'ar')
                or self.headers.get('Origin') != 'http://' + host
                or self.headers.get('Sec-Fetch-Site', 'same-origin') != 'same-origin'
                or self.headers.get('Content-Type') != 'application/octet-stream'
                or self.headers.get('Transfer-Encoding') is not None):
            return self.send_error(403)
        try:
            w = int(self.headers['X-Width'])
            h = int(self.headers['X-Height'])
            size = int(self.headers['Content-Length'])
            if not (1 <= w <= 524 and 1 <= h <= 524 and size == w*h*4):
                return self.send_error(400)
        except (TypeError, ValueError):
            return self.send_error(400)
        self.connection.settimeout(5)
        data = self.rfile.read(size)
        if len(data) != size:
            return self.send_error(400)
        self.close_connection = self.headers.get('Connection','').lower() == 'close'
        try:
            if not (ROOT / "cpu" / "libmediapipe.dll").is_file():
                return self.data(points=None, state="cpu-missing")
            from neo_cpu import infer
            points = infer(data, w, h, mode)
        except Exception as exc:
            print(f"NEO | CPU hand tracking failed. {error_detail(exc)}", flush=True)
            return self.send_error(503)
        self.data(points=points)


    def do_GET(self):
        try:
            self.route()
        except (ConnectionResetError, ConnectionAbortedError, BrokenPipeError, TimeoutError):
            self.close_connection = True

    def route(self):
        port = self.server.server_port
        if self.headers.get("Host", "") not in (f"127.0.0.1:{port}", f"localhost:{port}"):
            return self.send_error(403)
        url = urlsplit(self.path)
        if url.path == "/api/info":
            return self.data(app=APP_ID, device=self.server.device_address,
                             sdk=self.server.source.device is not None,
                             engine="MediaPipe Hand Landmarker", fps=self.server.source.fps)
        if url.path == "/api/frame":
            if self.headers.get("Sec-Fetch-Site", "same-origin") != "same-origin":
                return self.send_error(403)
            previous = parse_qs(url.query).get("after", ["0"])[0]
            item, state, seq = self.server.source.read(int(previous) if previous.isdecimal() and len(previous) < 16 else 0)
            if item is None:
                return self.data(state=state)
            jpeg, cfg = item
            return self.deliver(jpeg, "image/jpeg", {"X-Sequence": seq, "X-FPS": cfg["fps"]})
        target = (SITE / PAGES.get(url.path, url.path.lstrip("/"))).resolve()
        if SITE not in target.parents or not target.is_file() or target.suffix not in MIME:
            return self.send_error(404)
        self.deliver(target.read_bytes(), MIME[target.suffix])


def show_pages(port, options, has_sdk):
    base = f"http://127.0.0.1:{port}"
    suffix = "" if has_sdk else "?demo=1"
    classic = f"{base}/{suffix}"
    ar = f"{base}/ar/{suffix}"
    selected = ar if options.ar else classic
    print(f"  Classic  {classic}\n  AR       {ar}", flush=True)
    if not options.no_browser:
        webbrowser.open(selected)


def running_server(port, address):
    """Reuse a matching instance before importing the SDK or opening a camera."""
    try:
        with closing(HTTPConnection("127.0.0.1", port, timeout=.6)) as conn:
            conn.request("GET", "/api/info")
            response = conn.getresponse()
            if response.status == 200:
                info = json.loads(response.read(2048))
                if isinstance(info, dict) and info.get("app") == APP_ID and info.get("device") == address:
                    return info
    except (OSError, ValueError, HTTPException):
        pass
    return None


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--ar", action="store_true", help="Open AR instead of Classic. Both pages share the server.")
    parser.add_argument("--port", type=int, default=8766, help="First local port to try (default 8766)")
    parser.add_argument("--fps", type=int, default=30, choices=(0, 1, 2, 3, 4, 5, 6, 10, 12, 15, 20, 30, 60),
                        help="Color frame rate (default 30 fps). Use 0 to keep the camera setting.")
    parser.add_argument("--device", default="http://192.168.11.1", help="NEO camera address (default http://192.168.11.1)")
    parser.add_argument("--sdk", type=Path, default=DEFAULT_SDK, help="Path to the NEO SDK")
    parser.add_argument("--no-browser", action="store_true", help="Start without opening a browser")
    opts = parser.parse_args()
    if not 1 <= opts.port <= 65535:
        parser.error("--port must be between 1 and 65535.")
    sys.dont_write_bytecode = True
    if os.name == "nt":
        os.environ.pop("BROWSER", None)
    addr = opts.device if "://" in opts.device else "http://" + opts.device
    from prepare import missing_web_asset

    for name in ("classic/index.html", "ar/index.html", "shared/neo.json"):
        if not (SITE / name).is_file():
            raise SystemExit(f"Missing site/{name}. Restore it from the source package.")
    missing = missing_web_asset()
    if missing:
        raise SystemExit(f"Missing or empty file: {missing}. Run python prepare.py first.")
    for port in range(opts.port, min(opts.port + 12, 65536)):
        try:
            server = LocalServer(("127.0.0.1", port), Handler)
            break
        except OSError:
            info = running_server(port, addr)
            if info:
                print("NEO | The server is already running.")
                show_pages(port, opts, info["sdk"])
                return
    else:
        raise SystemExit("NEO | No local port is available. Use --port to try a different port.")
    with server:
        device = device_from_sdk(opts.sdk, addr)
        server.source = FrameSource(device, opts.fps)
        server.device_address = addr
        print("RoboBaton NEO | Christmas")
        show_pages(port, opts, device is not None)
        print("Press Ctrl+C to stop both pages.", flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            print("\nNEO | Server stopped.", flush=True)


if __name__ == "__main__":
    main()
