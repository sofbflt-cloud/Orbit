"""Start the ORBIT Flask backend inside the Android app process."""

from __future__ import annotations

import os
import secrets
import threading
from pathlib import Path

_SERVER = None
_SERVER_LOCK = threading.Lock()


def start_server(files_dir: str) -> bool:
    """Prepare persistent private app storage and start the loopback-only server."""
    global _SERVER

    with _SERVER_LOCK:
        if _SERVER is not None:
            return True

        base = Path(files_dir)
        app_root = base / "orbit"
        static_root = app_root / "static"
        data_root = base / "data"
        app_root.mkdir(parents=True, exist_ok=True)
        static_root.mkdir(parents=True, exist_ok=True)
        data_root.mkdir(parents=True, exist_ok=True)

        key_file = base / "orbit.secret"
        if key_file.exists():
            secret_key = key_file.read_text(encoding="utf-8").strip()
        else:
            secret_key = secrets.token_urlsafe(48)
            key_file.write_text(secret_key, encoding="utf-8")

        # These values are set before importing the Flask application.
        os.environ["ORBIT_ENV"] = "production"
        os.environ["ORBIT_SECRET_KEY"] = secret_key
        os.environ["ORBIT_DATABASE"] = str(data_root / "orbit.sqlite3")
        os.environ["ORBIT_COOKIE_SECURE"] = "0"

        import importlib

        orbit_module = importlib.import_module("orbit.app")
        orbit_module.ROOT = app_root
        orbit_module.app.static_folder = str(static_root)
        orbit_module.app.config["SESSION_COOKIE_SECURE"] = False

        from werkzeug.serving import make_server

        _SERVER = make_server(
            "127.0.0.1",
            8765,
            orbit_module.app,
            threaded=True,
        )
        thread = threading.Thread(
            target=_SERVER.serve_forever,
            name="orbit-local-web",
            daemon=True,
        )
        thread.start()

    return True
