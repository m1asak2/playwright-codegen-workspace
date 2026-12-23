import json
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer


VNC_PORT = 5900
STATUS_PORT = 6081


def is_busy() -> bool:
    port_hex = f"{VNC_PORT:04X}"

    for path in ("/proc/net/tcp", "/proc/net/tcp6"):
        try:
            with open(path) as f:
                next(f)

                for line in f:
                    fields = line.split()
                    local_port = fields[1].split(":")[-1]
                    state = fields[3]

                    if local_port == port_hex and state == "01":
                        return True

        except FileNotFoundError:
            if path == "/proc/net/tcp6":
                continue
            raise

    return False


class StatusHandler(BaseHTTPRequestHandler):

    def do_GET(self):
        if self.path != "/status":
            self.send_error(404)
            return

        try:
            busy = is_busy()

            self.send_json(200, {
                "busy": busy,
                "status": "busy" if busy else "available"
            })

        except OSError:
            self.send_json(503, {
                "busy": None,
                "status": "unknown"
            })

    def send_json(self, status_code, data):
        body = json.dumps(data).encode("utf-8")

        self.send_response(status_code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, format, *args):
        pass


if __name__ == "__main__":
    server = ThreadingHTTPServer(
        ("0.0.0.0", STATUS_PORT),
        StatusHandler
    )
    print(f"Status server listening on port {STATUS_PORT}", flush=True)
    server.serve_forever()