#!/usr/bin/env python3
"""Layanan kontrol minimal di host untuk menyalakan/mematikan container admin-training."""
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import hmac
import json
import os
import subprocess
import sys

HOST = os.environ.get("TRAINING_CTL_HOST", "172.19.0.1")
PORT = int(os.environ.get("TRAINING_CTL_PORT", "9101"))
TOKEN = os.environ.get("TRAINING_CTL_TOKEN", "")
WORKDIR = os.environ.get("TRAINING_CTL_DIR", "/srv/kopkar")
CONTAINER = "kopkar-admin-training-1"
COMPOSE_BASE = ["docker", "compose", "-f", "docker-compose.yml", "-f", "docker-compose.training.yml"]


def status_aktif() -> bool:
    r = subprocess.run(
        ["docker", "inspect", "-f", "{{.State.Running}}", CONTAINER],
        cwd=WORKDIR,
        capture_output=True,
        text=True,
        timeout=10,
    )
    return r.returncode == 0 and r.stdout.strip() == "true"


def jalankan_compose(*args: str) -> tuple[bool, str]:
    r = subprocess.run(
        [*COMPOSE_BASE, *args],
        cwd=WORKDIR,
        capture_output=True,
        text=True,
        timeout=120,
    )
    if r.returncode != 0:
        return False, (r.stderr or r.stdout or "Perintah docker compose gagal").strip()
    return True, ""


class Handler(BaseHTTPRequestHandler):
    def log_message(self, fmt: str, *args: object) -> None:
        sys.stderr.write(f"[training-ctl] {fmt % args}\n")

    def kirim(self, code: int, data: dict) -> None:
        body = json.dumps(data).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def berizin(self) -> bool:
        if not TOKEN:
            return False
        auth = self.headers.get("Authorization", "")
        if not auth.startswith("Bearer "):
            return False
        return hmac.compare_digest(auth[7:], TOKEN)

    def do_GET(self) -> None:
        if not self.berizin():
            return self.kirim(401, {"ok": False, "error": "Unauthorized"})
        if self.path == "/status":
            return self.kirim(200, {"ok": True, "aktif": status_aktif()})
        self.kirim(404, {"ok": False, "error": "Not found"})

    def do_POST(self) -> None:
        if not self.berizin():
            return self.kirim(401, {"ok": False, "error": "Unauthorized"})
        if self.path == "/start":
            ok, err = jalankan_compose("up", "-d", "admin-training")
            if not ok:
                return self.kirim(500, {"ok": False, "error": err})
            return self.kirim(200, {"ok": True, "aktif": status_aktif()})
        if self.path == "/stop":
            ok, err = jalankan_compose("stop", "admin-training")
            if not ok:
                return self.kirim(500, {"ok": False, "error": err})
            return self.kirim(200, {"ok": True, "aktif": status_aktif()})
        self.kirim(404, {"ok": False, "error": "Not found"})


if __name__ == "__main__":
    if not TOKEN:
        sys.exit("TRAINING_CTL_TOKEN wajib diisi")
    server = ThreadingHTTPServer((HOST, PORT), Handler)
    sys.stderr.write(f"[training-ctl] Listening on {HOST}:{PORT} (dir={WORKDIR})\n")
    server.serve_forever()
