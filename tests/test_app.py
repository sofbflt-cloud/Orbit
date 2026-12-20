import tempfile
import unittest
from pathlib import Path

from orbit import app as orbit_module


class OrbitAPITests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls._original_db = orbit_module.DB_PATH
        cls._temp = tempfile.TemporaryDirectory()
        orbit_module.DB_PATH = Path(cls._temp.name) / "test.sqlite3"
        orbit_module.init_db()
        orbit_module.app.config.update(TESTING=True, SESSION_COOKIE_SECURE=False)

    @classmethod
    def tearDownClass(cls):
        orbit_module.DB_PATH = cls._original_db
        cls._temp.cleanup()

    def setUp(self):
        # Keep each test isolated from the application's in-memory rate limiter.
        orbit_module.app.config["RATE_BUCKETS"] = {}
        with orbit_module.db() as con:
            con.execute("DELETE FROM users")
        self.client = orbit_module.app.test_client()
        self.csrf = None
        response = self.client.post("/api/auth/register", json={
            "email": "orbit@example.com",
            "display_name": "Orbit Tester",
            "password": "A-secure-password-123"
        })
        self.assertEqual(response.status_code, 201, response.get_json())
        self.csrf = response.get_json()["csrf_token"]

    def write(self, path, method="post", **kwargs):
        return getattr(self.client, method)(path, headers={"X-CSRF-Token": self.csrf}, **kwargs)

    def test_health(self):
        response = self.client.get("/api/health")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.get_json()["database"], "connected")

    def test_auth_and_csrf(self):
        denied = self.client.post("/api/projects", json={"name": "Blocked"})
        self.assertEqual(denied.status_code, 403)
        me = self.client.get("/api/me")
        self.assertEqual(me.status_code, 200)
        self.assertEqual(me.get_json()["user"]["email"], "orbit@example.com")

    def test_project_task_note_and_search(self):
        created = self.write("/api/projects", json={"name": "Orbit Launch", "description": "First release planning"})
        self.assertEqual(created.status_code, 201, created.get_json())
        project_id = created.get_json()["project"]["id"]
        task = self.write(f"/api/projects/{project_id}/tasks", json={"title": "Prepare release notes"})
        self.assertEqual(task.status_code, 201)
        task_id = task.get_json()["task"]["id"]
        updated = self.write(f"/api/tasks/{task_id}", method="patch", json={"done": True})
        self.assertEqual(updated.status_code, 200)
        self.assertEqual(updated.get_json()["task"]["done"], 1)
        note = self.write("/api/notes", json={"title": "Launch insight", "body": "A searchable product decision", "tags": "launch"})
        self.assertEqual(note.status_code, 201)
        search = self.client.get("/api/search?q=launch")
        self.assertEqual(search.status_code, 200)
        self.assertEqual(len(search.get_json()["projects"]), 1)
        self.assertEqual(len(search.get_json()["notes"]), 1)
        dashboard = self.client.get("/api/dashboard")
        self.assertEqual(dashboard.get_json()["counts"]["projects"], 1)
        self.assertEqual(dashboard.get_json()["counts"]["tasks_open"], 0)

    def test_workspace_join_and_access(self):
        workspace = self.write("/api/workspaces", json={"name": "Research Team"})
        self.assertEqual(workspace.status_code, 201)
        invite = workspace.get_json()["invite_code"]
        joined = self.write("/api/workspaces/join", json={"invite_code": invite})
        self.assertEqual(joined.status_code, 200)
        self.assertEqual(joined.get_json()["name"], "Research Team")

    def test_ai_is_not_faked_when_unconfigured(self):
        response = self.write("/api/studio/generate", json={"prompt": "Write a launch plan", "kind": "plan"})
        self.assertEqual(response.status_code, 503)
        self.assertIn("AI is not connected", response.get_json()["error"])

    def test_settings_do_not_expose_secrets(self):
        saved = self.write("/api/settings/ai", method="put", json={
            "base_url": "https://api.openai.com/v1", "model": "gpt-4o-mini", "api_key": "test-secret-key"
        })
        self.assertEqual(saved.status_code, 200)
        settings = self.client.get("/api/settings").get_json()
        self.assertTrue(settings["ai_configured"])
        self.assertNotIn("test-secret-key", str(settings))

    def test_login(self):
        self.client.post("/api/auth/logout", headers={"X-CSRF-Token": self.csrf}, json={})
        response = self.client.post("/api/auth/login", json={"email": "orbit@example.com", "password": "A-secure-password-123"})
        self.assertEqual(response.status_code, 200)
        self.assertTrue(response.get_json()["csrf_token"])


if __name__ == "__main__":
    unittest.main()
