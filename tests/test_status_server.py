import io
import runpy
import unittest
from pathlib import Path
from unittest.mock import Mock, patch

module = runpy.run_path(str(Path(__file__).resolve().parents[1] / "status-server.py"))
connection_status = module["connection_status"]
StatusHandler = module["StatusHandler"]


def row(local, remote=443, state="01"):
    return f"0: 0100007F:{local:04X} 0100007F:{remote:04X} {state}\n"


class StatusTests(unittest.TestCase):
    def check(self, vnc, remote, tcp="", tcp6=""):
        def read(path):
            data = tcp if path == "/proc/net/tcp" else tcp6
            if data is None:
                raise FileNotFoundError(path)
            return io.StringIO("header\n" + data)

        with patch("builtins.open", side_effect=read):
            self.assertEqual(connection_status(), {
                "busy": vnc or remote,
                "status": "busy" if vnc or remote else "available",
                "vnc_connected": vnc,
                "remote_connected": remote,
            })

    def test_available(self):
        self.check(False, False, row(5900, state="0A") + row(3001, state="06") + row(43000, 3001) + row(3000))

    def test_vnc_only(self):
        self.check(True, False, row(5900))

    def test_remote_only(self):
        self.check(False, True, tcp6=row(3001))

    def test_both(self):
        self.check(True, True, row(5900), row(3001))

    def test_missing_ipv6(self):
        self.check(False, True, row(3001), None)

    def test_read_failure(self):
        handler = Mock()
        handler.path = "/status"
        with patch("builtins.open", side_effect=PermissionError):
            StatusHandler.do_GET(handler)
        handler.send_json.assert_called_once_with(503, {
            "busy": None, "status": "unknown",
            "vnc_connected": None, "remote_connected": None,
        })


if __name__ == "__main__":
    unittest.main()
