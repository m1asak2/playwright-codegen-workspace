import json
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer


VNC_PORT = 5900
PLAYWRIGHT_PORT = 3001  # Internal server, not rejected gate connections
STATUS_PORT = 6081


def connection_status() -> dict:
    connected_ports = set()
    monitored_ports = {VNC_PORT, PLAYWRIGHT_PORT}

    for path in ("/proc/net/tcp", "/proc/net/tcp6"):
        try:
            with open(path) as f:
                next(f)

                for line in f:
                    fields = line.split()
                    if fields[3] != "01":
                        continue

                    local_port = int(fields[1].split(":")[-1], 16)
                    if local_port in monitored_ports:
                        connected_ports.add(local_port)

        except FileNotFoundError:
            if path == "/proc/net/tcp6":
                continue
            raise

    busy = bool(connected_ports)
    return {
        "busy": busy,
        "status": "busy" if busy else "available",
        "vnc_connected": VNC_PORT in connected_ports,
        "remote_connected": PLAYWRIGHT_PORT in connected_ports,
    }


class StatusHandler(BaseHTTPRequestHandler):

    def do_GET(self):
        if self.path != "/status":
            self.send_error(404)
            return

        try:
            self.send_json(200, connection_status())

        except OSError:
            self.send_json(503, {
                "busy": None,
                "status": "unknown",
                "vnc_connected": None,
                "remote_connected": None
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
