from __future__ import annotations

import base64
import hashlib
import hmac
import ipaddress
import json
import os
import re
import secrets
import sqlite3
import time
from datetime import datetime, timezone
from contextlib import contextmanager
from functools import wraps
from pathlib import Path
from urllib.parse import urlparse

import requests
from cryptography.fernet import Fernet, InvalidToken
from flask import Flask, jsonify, request, send_from_directory, session
from werkzeug.security import check_password_hash, generate_password_hash

ROOT = Path(__file__).resolve().parent
DB_PATH = Path(os.environ.get("ORBIT_DATABASE", ROOT.parent / "data" / "orbit.sqlite3"))
DB_PATH.parent.mkdir(parents=True, exist_ok=True)
SECRET_KEY = os.environ.get("ORBIT_SECRET_KEY", "")
if len(SECRET_KEY) < 32:
    if os.environ.get("ORBIT_ENV", "development") == "production":
        raise RuntimeError("ORBIT_SECRET_KEY must be set to a random value of at least 32 characters in production")
    SECRET_KEY = secrets.token_urlsafe(48)

fernet_key = base64.urlsafe_b64encode(hashlib.sha256((SECRET_KEY + ":orbit-v1-encryption").encode()).digest())
cipher = Fernet(fernet_key)
app = Flask(__name__, static_folder="static", static_url_path="/static")
app.config.update(
    SECRET_KEY=SECRET_KEY,
    SESSION_COOKIE_HTTPONLY=True,
    SESSION_COOKIE_SAMESITE="Lax",
    SESSION_COOKIE_SECURE=os.environ.get("ORBIT_COOKIE_SECURE", "0") == "1",
    PERMANENT_SESSION_LIFETIME=60 * 60 * 24 * 14,
    MAX_CONTENT_LENGTH=2 * 1024 * 1024,
)

SCHEMA = """
PRAGMA foreign_keys=ON;
CREATE TABLE IF NOT EXISTS users (
 id INTEGER PRIMARY KEY AUTOINCREMENT, email TEXT NOT NULL UNIQUE COLLATE NOCASE,
 display_name TEXT NOT NULL, password_hash TEXT NOT NULL, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS workspaces (
 id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 invite_code TEXT NOT NULL UNIQUE, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS workspace_members (
 workspace_id INTEGER NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
 user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 role TEXT NOT NULL DEFAULT 'member', joined_at TEXT NOT NULL,
 PRIMARY KEY(workspace_id,user_id)
);
CREATE TABLE IF NOT EXISTS projects (
 id INTEGER PRIMARY KEY AUTOINCREMENT, workspace_id INTEGER NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
 user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, name TEXT NOT NULL, description TEXT NOT NULL DEFAULT '',
 status TEXT NOT NULL DEFAULT 'active', progress INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS tasks (
 id INTEGER PRIMARY KEY AUTOINCREMENT, project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
 title TEXT NOT NULL, done INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS notes (
 id INTEGER PRIMARY KEY AUTOINCREMENT, workspace_id INTEGER NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
 user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, title TEXT NOT NULL, body TEXT NOT NULL DEFAULT '',
 tags TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS conversations (
 id INTEGER PRIMARY KEY AUTOINCREMENT, workspace_id INTEGER NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
 user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, title TEXT NOT NULL, mode TEXT NOT NULL DEFAULT 'assistant',
 created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS messages (
 id INTEGER PRIMARY KEY AUTOINCREMENT, conversation_id INTEGER NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
 role TEXT NOT NULL, content TEXT NOT NULL, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS workflows (
 id INTEGER PRIMARY KEY AUTOINCREMENT, workspace_id INTEGER NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
 user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, name TEXT NOT NULL, description TEXT NOT NULL DEFAULT '',
 prompt TEXT NOT NULL, enabled INTEGER NOT NULL DEFAULT 1, last_run_at TEXT
);
CREATE TABLE IF NOT EXISTS workflow_runs (
 id INTEGER PRIMARY KEY AUTOINCREMENT, workflow_id INTEGER NOT NULL REFERENCES workflows(id) ON DELETE CASCADE,
 status TEXT NOT NULL, output TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS user_settings (
 user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, ai_base_url TEXT NOT NULL DEFAULT 'https://api.openai.com/v1',
 ai_model TEXT NOT NULL DEFAULT 'gpt-4o-mini', ai_key_enc TEXT NOT NULL DEFAULT '', github_token_enc TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_projects_workspace ON projects(workspace_id);
CREATE INDEX IF NOT EXISTS idx_notes_workspace ON notes(workspace_id);
CREATE INDEX IF NOT EXISTS idx_conversations_user ON conversations(user_id,updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_messages_conversation ON messages(conversation_id,id);
"""


def now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


@contextmanager
def db():
    con = sqlite3.connect(DB_PATH, timeout=15)
    con.row_factory = sqlite3.Row
    con.execute("PRAGMA foreign_keys=ON")
    con.execute("PRAGMA busy_timeout=15000")
    try:
        yield con
        con.commit()
    except Exception:
        con.rollback()
        raise
    finally:
        con.close()


def init_db() -> None:
    with db() as con:
        con.execute("PRAGMA journal_mode=WAL")
        con.executescript(SCHEMA)


init_db()


def fail(message: str, status: int = 400):
    return jsonify({"error": message}), status


def body_json() -> dict:
    value = request.get_json(silent=True)
    return value if isinstance(value, dict) else {}


def clean_text(value, limit=5000) -> str:
    return str(value or "").strip()[:limit]


def encrypt(value: str) -> str:
    return cipher.encrypt(value.encode()).decode() if value else ""


def decrypt(value: str) -> str:
    if not value:
        return ""
    try:
        return cipher.decrypt(value.encode()).decode()
    except (InvalidToken, ValueError):
        return ""


def get_user():
    user_id = session.get("user_id")
    if not user_id:
        return None
    with db() as con:
        return con.execute("SELECT id,email,display_name,created_at FROM users WHERE id=?", (user_id,)).fetchone()


def login_required(fn):
    @wraps(fn)
    def wrapped(*args, **kwargs):
        if not session.get("user_id"):
            return fail("Please sign in to continue.", 401)
        if request.method not in ("GET", "HEAD", "OPTIONS"):
            expected = session.get("csrf_token", "")
            supplied = request.headers.get("X-CSRF-Token", "")
            if not expected or not hmac.compare_digest(expected, supplied):
                return fail("Your session token expired. Refresh and try again.",  CSRF_STATUS)
        return fn(*args, **kwargs)
    return wrapped


CSRF_STATUS = 403


def rate_limit(key: str, limit: int, window: int = 60) -> bool:
    # Lightweight per-process protection; use a shared proxy/rate limiter for multi-worker deployments.
    current = time.time()
    bucket = app.config.setdefault("RATE_BUCKETS", {})
    entries = [stamp for stamp in bucket.get(key, []) if current - stamp < window]
    if len(entries) >= limit:
        bucket[key] = entries
        return False
    entries.append(current)
    bucket[key] = entries
    if len(bucket) > 5000:
        app.config["RATE_BUCKETS"] = {k: v for k, v in bucket.items() if v and current - v[-1] < window}
    return True


def workspace_access(con: sqlite3.Connection, workspace_id: int, user_id: int) -> bool:
    return con.execute("SELECT 1 FROM workspace_members WHERE workspace_id=? AND user_id=?", (workspace_id, user_id)).fetchone() is not None


def default_workspace(con: sqlite3.Connection, user_id: int) -> int:
    row = con.execute("SELECT workspace_id FROM workspace_members WHERE user_id=? ORDER BY role='owner' DESC,joined_at LIMIT 1", (user_id,)).fetchone()
    return int(row[0]) if row else 0


def selected_workspace(con: sqlite3.Connection, user_id: int) -> int | None:
    raw = request.args.get("workspace_id") or request.headers.get("X-Workspace-ID")
    try:
        workspace_id = int(raw) if raw else default_workspace(con, user_id)
    except (TypeError, ValueError):
        return None
    return workspace_id if workspace_id and workspace_access(con, workspace_id, user_id) else None


def settings_for(con: sqlite3.Connection, user_id: int):
    row = con.execute("SELECT * FROM user_settings WHERE user_id=?", (user_id,)).fetchone()
    if not row:
        con.execute("INSERT OR IGNORE INTO user_settings(user_id) VALUES(?)", (user_id,))
        row = con.execute("SELECT * FROM user_settings WHERE user_id=?", (user_id,)).fetchone()
    return row


def validate_ai_url(url: str) -> bool:
    try:
        parsed = urlparse(url)
        if parsed.scheme != "https" or not parsed.hostname or parsed.username or parsed.password:
            return False
        host = parsed.hostname.lower()
        if host in {"localhost", "metadata.google.internal"} or host.endswith(".local"):
            return False
        try:
            ip = ipaddress.ip_address(host)
            if not ip.is_global:
                return False
        except ValueError:
            pass
        return True
    except Exception:
        return False


def ai_request(user_id: int, messages: list[dict], temperature: float = 0.4, max_tokens: int = 1800) -> str:
    if not rate_limit(f"ai:{user_id}", 45, 60):
        raise RuntimeError("AI request limit reached for this minute. Please try again shortly.")
    with db() as con:
        row = settings_for(con, user_id)
        key = decrypt(row["ai_key_enc"])
        base_url = row["ai_base_url"].rstrip("/")
        model = row["ai_model"]
    key = key or os.environ.get("OPENAI_API_KEY", "")
    base_url = os.environ.get("OPENAI_BASE_URL", base_url).rstrip("/")
    model = os.environ.get("OPENAI_MODEL", model)
    if not key:
        raise RuntimeError("AI is not connected yet. Add an API key in Settings → AI provider to enable this feature.")
    if not validate_ai_url(base_url):
        raise RuntimeError("The AI provider URL must be a public HTTPS endpoint.")
    try:
        response = requests.post(
            base_url + "/chat/completions",
            headers={"Authorization": f"Bearer {key}", "Content-Type": "application/json"},
            json={"model": model, "messages": messages, "temperature": temperature, "max_tokens": max_tokens},
            timeout=(10, 90),
            allow_redirects=False,
        )
        if response.status_code >= 400:
            detail = ""
            try:
                detail = response.json().get("error", {}).get("message", "")
            except Exception:
                detail = response.text[:300]
            raise RuntimeError(f"AI provider returned HTTP {response.status_code}: {detail or 'Request rejected'}")
        data = response.json()
        content = data["choices"][0]["message"]["content"]
        if isinstance(content, list):
            content = "\n".join(part.get("text", "") for part in content if isinstance(part, dict))
        content = clean_text(content, 30000)
        if not content:
            raise RuntimeError("The AI provider returned an empty response.")
        return content
    except requests.Timeout as exc:
        raise RuntimeError("The AI provider took too long to respond. Please try again.") from exc
    except requests.RequestException as exc:
        raise RuntimeError("Could not reach the AI provider. Check its URL and your connection.") from exc
    except (KeyError, IndexError, TypeError, ValueError) as exc:
        raise RuntimeError("The AI provider returned an unsupported response format.") from exc


MODE_PROMPTS = {
    "assistant": "You are ORBIT, a precise and thoughtful AI workspace assistant. Be useful, honest, structured, and explicit about uncertainty.",
    "plan": "You are ORBIT Planner. Turn goals into realistic milestones, tasks, dependencies, and risks. Never claim tasks were executed when they were only suggested.",
    "code": "You are ORBIT Code, a senior software engineer. Produce secure, maintainable code, explain assumptions, and include validation and tests. Never claim code was run unless it was.",
    "research": "You are ORBIT Research. Distinguish verified facts from assumptions, identify what needs current source verification, and never fabricate citations.",
    "write": "You are ORBIT Studio, an expert editor and creative partner. Match the requested tone and deliver polished, usable writing.",
    "analyze": "You are ORBIT Analyst. Examine evidence carefully, show calculations where helpful, identify limitations, and avoid unsupported conclusions.",
}


@app.after_request
def security_headers(response):
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
    response.headers["Permissions-Policy"] = "camera=(), microphone=(), geolocation=()"
    response.headers["Content-Security-Policy"] = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'"
    return response


@app.get("/")
def index():
    return send_from_directory(ROOT / "static", "index.html")


@app.get("/api/health")
def health():
    try:
        with db() as con:
            con.execute("SELECT 1")
        return jsonify({"status": "ok", "service": "ORBIT", "database": "connected"})
    except sqlite3.Error:
        return fail("Database unavailable", 503)


@app.post("/api/auth/register")
def register():
    ip = request.remote_addr or "unknown"
    if not rate_limit(f"register:{ip}", 5, 3600):
        return fail("Too many registration attempts. Try again later.", 429)
    data = body_json()
    email = clean_text(data.get("email"), 254).lower()
    name = clean_text(data.get("display_name"), 70)
    password = str(data.get("password") or "")
    if not re.fullmatch(r"[^\s@]+@[^\s@]+\.[^\s@]+", email):
        return fail("Enter a valid email address.")
    if len(name) < 2:
        return fail("Your name must contain at least 2 characters.")
    if len(password) < 10 or len(password) > 128:
        return fail("Use a password between 10 and 128 characters.")
    try:
        with db() as con:
            cur = con.execute("INSERT INTO users(email,display_name,password_hash,created_at) VALUES(?,?,?,?)", (email, name, generate_password_hash(password, method="scrypt"), now()))
            uid = cur.lastrowid
            workspace_name = f"{name}'s workspace"
            invite = secrets.token_urlsafe(9)
            wid = con.execute("INSERT INTO workspaces(name,owner_id,invite_code,created_at) VALUES(?,?,?,?)", (workspace_name, uid, invite, now())).lastrowid
            con.execute("INSERT INTO workspace_members(workspace_id,user_id,role,joined_at) VALUES(?,?,?,?)", (wid, uid, "owner", now()))
            con.execute("INSERT INTO user_settings(user_id) VALUES(?)", (uid,))
    except sqlite3.IntegrityError:
        return fail("An account with this email already exists.", 409)
    session.clear()
    session.permanent = True
    session["user_id"] = uid
    session["csrf_token"] = secrets.token_urlsafe(32)
    return jsonify({"user": {"id": uid, "email": email, "display_name": name}, "csrf_token": session["csrf_token"]}), 201


@app.post("/api/auth/login")
def login():
    ip = request.remote_addr or "unknown"
    if not rate_limit(f"login:{ip}", 10, 300):
        return fail("Too many sign-in attempts. Try again in a few minutes.", 429)
    data = body_json()
    email = clean_text(data.get("email"), 254).lower()
    password = str(data.get("password") or "")
    with db() as con:
        user = con.execute("SELECT * FROM users WHERE email=?", (email,)).fetchone()
    if not user or not check_password_hash(user["password_hash"], password):
        return fail("Email or password is incorrect.", 401)
    session.clear()
    session.permanent = True
    session["user_id"] = user["id"]
    session["csrf_token"] = secrets.token_urlsafe(32)
    return jsonify({"user": {"id": user["id"], "email": user["email"], "display_name": user["display_name"]}, "csrf_token": session["csrf_token"]})


@app.post("/api/auth/logout")
@login_required
def logout():
    session.clear()
    return jsonify({"ok": True})


@app.get("/api/me")
@login_required
def me():
    user = get_user()
    with db() as con:
        workspaces = con.execute("SELECT w.id,w.name,wm.role FROM workspaces w JOIN workspace_members wm ON wm.workspace_id=w.id WHERE wm.user_id=? ORDER BY w.id", (user["id"],)).fetchall()
    return jsonify({"user": dict(user), "csrf_token": session["csrf_token"], "workspaces": [dict(w) for w in workspaces]})


@app.get("/api/dashboard")
@login_required
def dashboard():
    uid = session["user_id"]
    with db() as con:
        wid = selected_workspace(con, uid)
        if not wid:
            return fail("Workspace not found or access denied.", 404)
        projects = con.execute("SELECT * FROM projects WHERE workspace_id=? ORDER BY updated_at DESC LIMIT 6", (wid,)).fetchall()
        counts = {
            "projects": con.execute("SELECT COUNT(*) FROM projects WHERE workspace_id=?", (wid,)).fetchone()[0],
            "notes": con.execute("SELECT COUNT(*) FROM notes WHERE workspace_id=?", (wid,)).fetchone()[0],
            "automations": con.execute("SELECT COUNT(*) FROM workflows WHERE workspace_id=? AND enabled=1", (wid,)).fetchone()[0],
            "tasks_open": con.execute("SELECT COUNT(*) FROM tasks t JOIN projects p ON p.id=t.project_id WHERE p.workspace_id=? AND t.done=0", (wid,)).fetchone()[0],
        }
        latest_notes = con.execute("SELECT id,title,updated_at FROM notes WHERE workspace_id=? ORDER BY updated_at DESC LIMIT 4", (wid,)).fetchall()
    return jsonify({"counts": counts, "projects": [dict(p) for p in projects], "notes": [dict(n) for n in latest_notes]})


@app.get("/api/workspaces")
@login_required
def list_workspaces():
    with db() as con:
        rows = con.execute("SELECT w.id,w.name,w.invite_code,wm.role,(SELECT COUNT(*) FROM workspace_members m WHERE m.workspace_id=w.id) AS members FROM workspaces w JOIN workspace_members wm ON wm.workspace_id=w.id WHERE wm.user_id=? ORDER BY w.id", (session["user_id"],)).fetchall()
    return jsonify({"workspaces": [dict(r) for r in rows]})


@app.post("/api/workspaces")
@login_required
def create_workspace():
    name = clean_text(body_json().get("name"), 70)
    if len(name) < 2:
        return fail("Workspace name must contain at least 2 characters.")
    with db() as con:
        invite = secrets.token_urlsafe(9)
        wid = con.execute("INSERT INTO workspaces(name,owner_id,invite_code,created_at) VALUES(?,?,?,?)", (name, session["user_id"], invite, now())).lastrowid
        con.execute("INSERT INTO workspace_members(workspace_id,user_id,role,joined_at) VALUES(?,?,?,?)", (wid, session["user_id"], "owner", now()))
    return jsonify({"id": wid, "name": name, "invite_code": invite, "role": "owner", "members": 1}), 201


@app.post("/api/workspaces/join")
@login_required
def join_workspace():
    code = clean_text(body_json().get("invite_code"), 80)
    if not code:
        return fail("Enter an invitation code.")
    with db() as con:
        workspace = con.execute("SELECT id,name FROM workspaces WHERE invite_code=?", (code,)).fetchone()
        if not workspace:
            return fail("Invitation code not found.", 404)
        con.execute("INSERT OR IGNORE INTO workspace_members(workspace_id,user_id,role,joined_at) VALUES(?,?,?,?)", (workspace["id"], session["user_id"], "member", now()))
        members = con.execute("SELECT COUNT(*) FROM workspace_members WHERE workspace_id=?", (workspace["id"],)).fetchone()[0]
    return jsonify({"id": workspace["id"], "name": workspace["name"], "members": members, "role": "member"})


@app.get("/api/projects")
@login_required
def list_projects():
    with db() as con:
        wid = selected_workspace(con, session["user_id"])
        if not wid:
            return fail("Workspace not found or access denied.", 404)
        rows = con.execute("SELECT p.*, (SELECT COUNT(*) FROM tasks t WHERE t.project_id=p.id) AS task_count, (SELECT COUNT(*) FROM tasks t WHERE t.project_id=p.id AND t.done=1) AS task_done FROM projects p WHERE workspace_id=? ORDER BY updated_at DESC", (wid,)).fetchall()
    return jsonify({"projects": [dict(r) for r in rows]})


@app.post("/api/projects")
@login_required
def create_project():
    data = body_json()
    name = clean_text(data.get("name"), 100)
    description = clean_text(data.get("description"), 1200)
    if len(name) < 2:
        return fail("Project name must contain at least 2 characters.")
    with db() as con:
        wid = selected_workspace(con, session["user_id"])
        if not wid:
            return fail("Workspace not found or access denied.", 404)
        pid = con.execute("INSERT INTO projects(workspace_id,user_id,name,description,created_at,updated_at) VALUES(?,?,?,?,?,?)", (wid, session["user_id"], name, description, now(), now())).lastrowid
        project = con.execute("SELECT * FROM projects WHERE id=?", (pid,)).fetchone()
    return jsonify({"project": dict(project)}), 201


@app.patch("/api/projects/<int:project_id>")
@login_required
def update_project(project_id):
    data = body_json()
    with db() as con:
        project = con.execute("SELECT p.* FROM projects p JOIN workspace_members m ON m.workspace_id=p.workspace_id WHERE p.id=? AND m.user_id=?", (project_id, session["user_id"])).fetchone()
        if not project:
            return fail("Project not found.", 404)
        name = clean_text(data.get("name", project["name"]), 100)
        description = clean_text(data.get("description", project["description"]), 1200)
        status = data.get("status", project["status"])
        progress = data.get("progress", project["progress"])
        if len(name) < 2:
            return fail("Project name must contain at least 2 characters.")
        if status not in ("active", "paused", "completed"):
            return fail("Invalid project status.")
        try:
            progress = max(0, min(100, int(progress)))
        except (ValueError, TypeError):
            return fail("Progress must be a number between 0 and 100.")
        con.execute("UPDATE projects SET name=?,description=?,status=?,progress=?,updated_at=? WHERE id=?", (name, description, status, progress, now(), project_id))
        updated = con.execute("SELECT * FROM projects WHERE id=?", (project_id,)).fetchone()
    return jsonify({"project": dict(updated)})


@app.delete("/api/projects/<int:project_id>")
@login_required
def delete_project(project_id):
    with db() as con:
        cur = con.execute("DELETE FROM projects WHERE id=? AND workspace_id IN (SELECT workspace_id FROM workspace_members WHERE user_id=?)", (project_id, session["user_id"]))
        if not cur.rowcount:
            return fail("Project not found.", 404)
    return jsonify({"ok": True})


@app.get("/api/projects/<int:project_id>/tasks")
@login_required
def list_tasks(project_id):
    with db() as con:
        allowed = con.execute("SELECT 1 FROM projects p JOIN workspace_members m ON m.workspace_id=p.workspace_id WHERE p.id=? AND m.user_id=?", (project_id, session["user_id"])).fetchone()
        if not allowed:
            return fail("Project not found.", 404)
        rows = con.execute("SELECT * FROM tasks WHERE project_id=? ORDER BY id DESC", (project_id,)).fetchall()
    return jsonify({"tasks": [dict(r) for r in rows]})


@app.post("/api/projects/<int:project_id>/tasks")
@login_required
def create_task(project_id):
    title = clean_text(body_json().get("title"), 200)
    if len(title) < 2:
        return fail("Task title must contain at least 2 characters.")
    with db() as con:
        allowed = con.execute("SELECT 1 FROM projects p JOIN workspace_members m ON m.workspace_id=p.workspace_id WHERE p.id=? AND m.user_id=?", (project_id, session["user_id"])).fetchone()
        if not allowed:
            return fail("Project not found.", 404)
        tid = con.execute("INSERT INTO tasks(project_id,title,created_at) VALUES(?,?,?)", (project_id, title, now())).lastrowid
        task = con.execute("SELECT * FROM tasks WHERE id=?", (tid,)).fetchone()
    return jsonify({"task": dict(task)}), 201


@app.patch("/api/tasks/<int:task_id>")
@login_required
def update_task(task_id):
    done = bool(body_json().get("done"))
    with db() as con:
        cur = con.execute("UPDATE tasks SET done=? WHERE id=? AND project_id IN (SELECT p.id FROM projects p JOIN workspace_members m ON m.workspace_id=p.workspace_id WHERE m.user_id=?)", (1 if done else 0, task_id, session["user_id"]))
        if not cur.rowcount:
            return fail("Task not found.", 404)
        task = con.execute("SELECT * FROM tasks WHERE id=?", (task_id,)).fetchone()
    return jsonify({"task": dict(task)})


@app.get("/api/notes")
@login_required
def list_notes():
    with db() as con:
        wid = selected_workspace(con, session["user_id"])
        if not wid:
            return fail("Workspace not found or access denied.", 404)
        rows = con.execute("SELECT * FROM notes WHERE workspace_id=? ORDER BY updated_at DESC", (wid,)).fetchall()
    return jsonify({"notes": [dict(r) for r in rows]})


@app.post("/api/notes")
@login_required
def create_note():
    data = body_json()
    title = clean_text(data.get("title"), 140)
    content = clean_text(data.get("body"), 20000)
    tags = clean_text(data.get("tags"), 300)
    if len(title) < 2:
        return fail("Note title must contain at least 2 characters.")
    with db() as con:
        wid = selected_workspace(con, session["user_id"])
        if not wid:
            return fail("Workspace not found or access denied.", 404)
        nid = con.execute("INSERT INTO notes(workspace_id,user_id,title,body,tags,created_at,updated_at) VALUES(?,?,?,?,?,?,?)", (wid, session["user_id"], title, content, tags, now(), now())).lastrowid
        note = con.execute("SELECT * FROM notes WHERE id=?", (nid,)).fetchone()
    return jsonify({"note": dict(note)}), 201


@app.patch("/api/notes/<int:note_id>")
@login_required
def update_note(note_id):
    data = body_json()
    with db() as con:
        note = con.execute("SELECT n.* FROM notes n JOIN workspace_members m ON m.workspace_id=n.workspace_id WHERE n.id=? AND m.user_id=?", (note_id, session["user_id"])).fetchone()
        if not note:
            return fail("Note not found.", 404)
        title = clean_text(data.get("title", note["title"]), 140)
        content = clean_text(data.get("body", note["body"]), 20000)
        tags = clean_text(data.get("tags", note["tags"]), 300)
        if len(title) < 2:
            return fail("Note title must contain at least 2 characters.")
        con.execute("UPDATE notes SET title=?,body=?,tags=?,updated_at=? WHERE id=?", (title, content, tags, now(), note_id))
        updated = con.execute("SELECT * FROM notes WHERE id=?", (note_id,)).fetchone()
    return jsonify({"note": dict(updated)})


@app.delete("/api/notes/<int:note_id>")
@login_required
def delete_note(note_id):
    with db() as con:
        cur = con.execute("DELETE FROM notes WHERE id=? AND workspace_id IN (SELECT workspace_id FROM workspace_members WHERE user_id=?)", (note_id, session["user_id"]))
        if not cur.rowcount:
            return fail("Note not found.", 404)
    return jsonify({"ok": True})


@app.get("/api/conversations")
@login_required
def list_conversations():
    with db() as con:
        wid = selected_workspace(con, session["user_id"])
        if not wid:
            return fail("Workspace not found or access denied.", 404)
        rows = con.execute("SELECT id,title,mode,created_at,updated_at FROM conversations WHERE user_id=? AND workspace_id=? ORDER BY updated_at DESC LIMIT 50", (session["user_id"], wid)).fetchall()
    return jsonify({"conversations": [dict(r) for r in rows]})


@app.post("/api/conversations")
@login_required
def create_conversation():
    data = body_json()
    title = clean_text(data.get("title"), 120) or "New conversation"
    mode = clean_text(data.get("mode"), 20) or "assistant"
    if mode not in MODE_PROMPTS:
        mode = "assistant"
    with db() as con:
        wid = selected_workspace(con, session["user_id"])
        if not wid:
            return fail("Workspace not found or access denied.", 404)
        cid = con.execute("INSERT INTO conversations(workspace_id,user_id,title,mode,created_at,updated_at) VALUES(?,?,?,?,?,?)", (wid, session["user_id"], title, mode, now(), now())).lastrowid
    return jsonify({"id": cid, "title": title, "mode": mode}), 201


@app.get("/api/conversations/<int:conversation_id>")
@login_required
def get_conversation(conversation_id):
    with db() as con:
        conv = con.execute("SELECT * FROM conversations WHERE id=? AND user_id=?", (conversation_id, session["user_id"])).fetchone()
        if not conv or not workspace_access(con, conv["workspace_id"], session["user_id"]):
            return fail("Conversation not found.", 404)
        messages = con.execute("SELECT role,content,created_at FROM messages WHERE conversation_id=? ORDER BY id", (conversation_id,)).fetchall()
    return jsonify({"conversation": dict(conv), "messages": [dict(m) for m in messages]})


def perform_chat(user_id: int, conversation_id: int | None, message: str, mode: str):
    if mode not in MODE_PROMPTS:
        mode = "assistant"
    with db() as con:
        wid = selected_workspace(con, user_id)
        if not wid:
            raise LookupError("Workspace not found or access denied.")
        if conversation_id:
            conv = con.execute("SELECT * FROM conversations WHERE id=? AND user_id=? AND workspace_id=?", (conversation_id, user_id, wid)).fetchone()
            if not conv:
                raise LookupError("Conversation not found.")
            mode = conv["mode"]
        else:
            title = message[:58] + ("…" if len(message) > 58 else "")
            conversation_id = con.execute("INSERT INTO conversations(workspace_id,user_id,title,mode,created_at,updated_at) VALUES(?,?,?,?,?,?)", (wid, user_id, title or "New conversation", mode, now(), now())).lastrowid
        history = con.execute("SELECT role,content FROM messages WHERE conversation_id=? ORDER BY id DESC LIMIT 16", (conversation_id,)).fetchall()
    conversation = [{"role": "system", "content": MODE_PROMPTS[mode]}]
    conversation.extend({"role": item["role"], "content": item["content"]} for item in reversed(history))
    conversation.append({"role": "user", "content": message})
    answer = ai_request(user_id, conversation)
    with db() as con:
        con.execute("INSERT INTO messages(conversation_id,role,content,created_at) VALUES(?,?,?,?)", (conversation_id, "user", message, now()))
        con.execute("INSERT INTO messages(conversation_id,role,content,created_at) VALUES(?,?,?,?)", (conversation_id, "assistant", answer, now()))
        con.execute("UPDATE conversations SET updated_at=? WHERE id=?", (now(), conversation_id))
    return conversation_id, answer


@app.post("/api/chat")
@login_required
def chat():
    if not rate_limit(f"chat:{session['user_id']}", 30, 60):
        return fail("You're sending messages too quickly. Please slow down.", 429)
    data = body_json()
    message = clean_text(data.get("message"), 12000)
    if not message:
        return fail("Write a message first.")
    try:
        cid = int(data["conversation_id"]) if data.get("conversation_id") else None
        result_id, answer = perform_chat(session["user_id"], cid, message, clean_text(data.get("mode"), 20) or "assistant")
        return jsonify({"conversation_id": result_id, "answer": answer})
    except LookupError as exc:
        return fail(str(exc), 404)
    except RuntimeError as exc:
        return fail(str(exc), 503)
    except (ValueError, TypeError):
        return fail("Invalid conversation identifier.")


@app.post("/api/studio/generate")
@login_required
def studio_generate():
    data = body_json()
    prompt = clean_text(data.get("prompt"), 10000)
    kind = clean_text(data.get("kind"), 30) or "writing"
    if len(prompt) < 3:
        return fail("Describe what you want to create.")
    instructions = {
        "writing": "Create polished, ready-to-use writing. Follow the requested format and tone.",
        "code": "Create production-minded code. Include assumptions, safe defaults, and usage instructions.",
        "plan": "Create an actionable project plan with milestones, owners/roles, dependencies, and risks.",
        "ideas": "Generate original, specific ideas and explain their practical value.",
    }.get(kind, "Create a useful, complete result matching the prompt.")
    try:
        output = ai_request(session["user_id"], [{"role": "system", "content": "You are ORBIT Studio. " + instructions}, {"role": "user", "content": prompt}], 0.65, 3000)
    except RuntimeError as exc:
        return fail(str(exc), 503)
    return jsonify({"output": output, "kind": kind})


@app.get("/api/workflows")
@login_required
def list_workflows():
    with db() as con:
        wid = selected_workspace(con, session["user_id"])
        if not wid:
            return fail("Workspace not found or access denied.", 404)
        rows = con.execute("SELECT * FROM workflows WHERE workspace_id=? ORDER BY id DESC", (wid,)).fetchall()
    return jsonify({"workflows": [dict(r) for r in rows]})


@app.post("/api/workflows")
@login_required
def create_workflow():
    data = body_json()
    name = clean_text(data.get("name"), 100)
    description = clean_text(data.get("description"), 500)
    prompt = clean_text(data.get("prompt"), 5000)
    if len(name) < 2 or len(prompt) < 5:
        return fail("Add a workflow name and a clear instruction.")
    with db() as con:
        wid = selected_workspace(con, session["user_id"])
        if not wid:
            return fail("Workspace not found or access denied.", 404)
        workflow_id = con.execute("INSERT INTO workflows(workspace_id,user_id,name,description,prompt) VALUES(?,?,?,?,?)", (wid, session["user_id"], name, description, prompt)).lastrowid
        workflow = con.execute("SELECT * FROM workflows WHERE id=?", (workflow_id,)).fetchone()
    return jsonify({"workflow": dict(workflow)}), 201


@app.patch("/api/workflows/<int:workflow_id>")
@login_required
def update_workflow(workflow_id):
    enabled = 1 if bool(body_json().get("enabled", True)) else 0
    with db() as con:
        cur = con.execute("UPDATE workflows SET enabled=? WHERE id=? AND workspace_id IN (SELECT workspace_id FROM workspace_members WHERE user_id=?)", (enabled, workflow_id, session["user_id"]))
        if not cur.rowcount:
            return fail("Workflow not found.", 404)
        workflow = con.execute("SELECT * FROM workflows WHERE id=?", (workflow_id,)).fetchone()
    return jsonify({"workflow": dict(workflow)})


@app.delete("/api/workflows/<int:workflow_id>")
@login_required
def delete_workflow(workflow_id):
    with db() as con:
        cur = con.execute("DELETE FROM workflows WHERE id=? AND workspace_id IN (SELECT workspace_id FROM workspace_members WHERE user_id=?)", (workflow_id, session["user_id"]))
        if not cur.rowcount:
            return fail("Workflow not found.", 404)
    return jsonify({"ok": True})


@app.post("/api/workflows/<int:workflow_id>/run")
@login_required
def run_workflow(workflow_id):
    with db() as con:
        workflow = con.execute("SELECT w.* FROM workflows w JOIN workspace_members m ON m.workspace_id=w.workspace_id WHERE w.id=? AND m.user_id=?", (workflow_id, session["user_id"])).fetchone()
        if not workflow:
            return fail("Workflow not found.", 404)
        if not workflow["enabled"]:
            return fail("This workflow is paused.", 409)
    try:
        output = ai_request(session["user_id"], [{"role": "system", "content": "You are an execution engine for an ORBIT user-defined workflow. Complete the requested intellectual task and return a clear result. Never claim to perform actions outside this application."}, {"role": "user", "content": workflow["prompt"]}], 0.3, 2000)
    except RuntimeError as exc:
        return fail(str(exc), 503)
    with db() as con:
        run_id = con.execute("INSERT INTO workflow_runs(workflow_id,status,output,created_at) VALUES(?,?,?,?)", (workflow_id, "completed", output, now())).lastrowid
        con.execute("UPDATE workflows SET last_run_at=? WHERE id=?", (now(), workflow_id))
    return jsonify({"run_id": run_id, "status": "completed", "output": output})


@app.get("/api/workflows/<int:workflow_id>/runs")
@login_required
def workflow_runs(workflow_id):
    with db() as con:
        allowed = con.execute("SELECT 1 FROM workflows w JOIN workspace_members m ON m.workspace_id=w.workspace_id WHERE w.id=? AND m.user_id=?", (workflow_id, session["user_id"])).fetchone()
        if not allowed:
            return fail("Workflow not found.", 404)
        runs = con.execute("SELECT * FROM workflow_runs WHERE workflow_id=? ORDER BY id DESC LIMIT 20", (workflow_id,)).fetchall()
    return jsonify({"runs": [dict(r) for r in runs]})


@app.get("/api/settings")
@login_required
def get_settings():
    with db() as con:
        row = settings_for(con, session["user_id"])
    env_ai = bool(os.environ.get("OPENAI_API_KEY"))
    return jsonify({"ai_base_url": row["ai_base_url"], "ai_model": row["ai_model"], "ai_configured": bool(row["ai_key_enc"]) or env_ai, "github_configured": bool(row["github_token_enc"]), "ai_source": "environment" if env_ai and not row["ai_key_enc"] else "account"})


@app.put("/api/settings/ai")
@login_required
def update_ai_settings():
    data = body_json()
    base_url = clean_text(data.get("base_url", "https://api.openai.com/v1"), 500).rstrip("/")
    model = clean_text(data.get("model", "gpt-4o-mini"), 100)
    api_key = str(data.get("api_key") or "").strip()
    clear = bool(data.get("clear_key"))
    if not validate_ai_url(base_url):
        return fail("Use a public HTTPS-compatible OpenAI API endpoint.")
    if not re.fullmatch(r"[A-Za-z0-9._:/-]{1,100}", model):
        return fail("Model name contains unsupported characters.")
    if len(api_key) > 500:
        return fail("API key is too long.")
    with db() as con:
        settings_for(con, session["user_id"])
        if api_key:
            con.execute("UPDATE user_settings SET ai_base_url=?,ai_model=?,ai_key_enc=? WHERE user_id=?", (base_url, model, encrypt(api_key), session["user_id"]))
        elif clear:
            con.execute("UPDATE user_settings SET ai_base_url=?,ai_model=?,ai_key_enc='' WHERE user_id=?", (base_url, model, session["user_id"]))
        else:
            con.execute("UPDATE user_settings SET ai_base_url=?,ai_model=? WHERE user_id=?", (base_url, model, session["user_id"]))
    return jsonify({"ok": True, "ai_configured": bool(api_key) or (not clear and bool(os.environ.get("OPENAI_API_KEY")))})


@app.put("/api/settings/github")
@login_required
def update_github_settings():
    data = body_json()
    token = str(data.get("token") or "").strip()
    clear = bool(data.get("clear_token"))
    if len(token) > 500:
        return fail("GitHub token is too long.")
    with db() as con:
        settings_for(con, session["user_id"])
        if token:
            con.execute("UPDATE user_settings SET github_token_enc=? WHERE user_id=?", (encrypt(token), session["user_id"]))
        elif clear:
            con.execute("UPDATE user_settings SET github_token_enc='' WHERE user_id=?", (session["user_id"],))
    with db() as con:
        current = settings_for(con, session["user_id"])
        configured = bool(current["github_token_enc"])
    return jsonify({"ok": True, "github_configured": configured})


def github_token(user_id: int) -> str:
    with db() as con:
        row = settings_for(con, user_id)
    return decrypt(row["github_token_enc"])


@app.get("/api/github/repos")
@login_required
def github_repositories():
    token = github_token(session["user_id"])
    if not token:
        return fail("Connect a GitHub personal access token in Settings first.", 409)
    try:
        response = requests.get("https://api.github.com/user/repos", headers={"Authorization": f"Bearer {token}", "Accept": "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28"}, params={"sort": "updated", "per_page": 50, "affiliation": "owner,collaborator,organization_member"}, timeout=(8, 25))
        if response.status_code >= 400:
            return fail(f"GitHub returned HTTP {response.status_code}. Check the token permissions.", 502)
        repos = [{"full_name": item["full_name"], "private": item["private"], "html_url": item["html_url"], "default_branch": item.get("default_branch", "main"), "description": item.get("description") or ""} for item in response.json()]
        return jsonify({"repositories": repos})
    except requests.RequestException:
        return fail("Could not reach GitHub. Try again.", 502)


@app.post("/api/github/file")
@login_required
def github_write_file():
    data = body_json()
    owner_repo = clean_text(data.get("repository"), 200)
    path = clean_text(data.get("path"), 500).lstrip("/")
    content = str(data.get("content") or "")
    message = clean_text(data.get("message"), 200) or "Update with ORBIT"
    token = github_token(session["user_id"])
    if not token:
        return fail("Connect GitHub in Settings first.", 409)
    if not re.fullmatch(r"[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+", owner_repo) or not path or ".." in path.split("/"):
        return fail("Choose a valid repository and file path.")
    if len(content) > 500000:
        return fail("File content is too large (500 KB maximum).")
    headers = {"Authorization": f"Bearer {token}", "Accept": "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28"}
    url = f"https://api.github.com/repos/{owner_repo}/contents/{path}"
    payload = {"message": message, "content": base64.b64encode(content.encode()).decode()}
    try:
        current = requests.get(url, headers=headers, timeout=(8, 20))
        if current.status_code == 200:
            payload["sha"] = current.json().get("sha")
        elif current.status_code != 404:
            return fail(f"GitHub could not read this path (HTTP {current.status_code}).", 502)
        saved = requests.put(url, headers=headers, json=payload, timeout=(8, 30))
        if saved.status_code >= 400:
            return fail(f"GitHub rejected the commit (HTTP {saved.status_code}). Check repository write access.", 502)
        result = saved.json()
        return jsonify({"ok": True, "url": result.get("content", {}).get("html_url"), "commit": result.get("commit", {}).get("html_url")})
    except requests.RequestException:
        return fail("Could not reach GitHub. Try again.", 502)


@app.get("/api/search")
@login_required
def search_all():
    query = clean_text(request.args.get("q"), 100)
    if len(query) < 2:
        return jsonify({"projects": [], "notes": []})
    pattern = "%" + query.replace("%", "\\%").replace("_", "\\_") + "%"
    with db() as con:
        wid = selected_workspace(con, session["user_id"])
        if not wid:
            return fail("Workspace not found or access denied.", 404)
        projects = con.execute("SELECT id,name,description FROM projects WHERE workspace_id=? AND (name LIKE ? ESCAPE '\\' OR description LIKE ? ESCAPE '\\') LIMIT 8", (wid, pattern, pattern)).fetchall()
        notes = con.execute("SELECT id,title,body FROM notes WHERE workspace_id=? AND (title LIKE ? ESCAPE '\\' OR body LIKE ? ESCAPE '\\') LIMIT 8", (wid, pattern, pattern)).fetchall()
    return jsonify({"projects": [dict(x) for x in projects], "notes": [dict(x) for x in notes]})


@app.errorhandler(413)
def too_large(_error):
    return fail("Request is too large.", 413)


@app.errorhandler(404)
def not_found(_error):
    if request.path.startswith("/api/"):
        return fail("API route not found.", 404)
    return send_from_directory(ROOT / "static", "index.html")


if __name__ == "__main__":
    app.run(host=os.environ.get("HOST", "127.0.0.1"), port=int(os.environ.get("PORT", "8000")), debug=False)
