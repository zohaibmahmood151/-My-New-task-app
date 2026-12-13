import json
import threading
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
from urllib.error import HTTPError
from urllib.request import Request, urlopen

import app


class TaskApiTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.temporary_directory = tempfile.TemporaryDirectory(prefix="daymark-python-test-")
        cls.data_file = Path(cls.temporary_directory.name) / "tasks.json"
        cls.data_file_patch = patch.object(app, "DATA_FILE", cls.data_file)
        cls.data_file_patch.start()
        cls.server = app.create_server("127.0.0.1", 0)
        cls.server_thread = threading.Thread(target=cls.server.serve_forever, daemon=True)
        cls.server_thread.start()
        cls.base_url = f"http://127.0.0.1:{cls.server.server_port}"

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()
        cls.server.server_close()
        cls.server_thread.join(timeout=2)
        cls.data_file_patch.stop()
        cls.temporary_directory.cleanup()

    def request_json(self, method, path, payload=None):
        body = None if payload is None else json.dumps(payload).encode("utf-8")
        request = Request(
            f"{self.base_url}{path}",
            data=body,
            headers={"Content-Type": "application/json"} if body is not None else {},
            method=method,
        )
        try:
            with urlopen(request) as response:
                response_body = response.read()
                return response.status, json.loads(response_body) if response_body else None
        except HTTPError as error:
            with error:
                response_body = error.read()
                return error.code, json.loads(response_body) if response_body else None

    def test_health_and_seed_data(self):
        status, health = self.request_json("GET", "/api/health")
        self.assertEqual(status, 200)
        self.assertEqual(health, {"status": "ok"})

        status, tasks = self.request_json("GET", "/api/tasks")
        self.assertEqual(status, 200)
        self.assertEqual(len(tasks), 6)

    def test_validates_and_persists_task_crud(self):
        status, error = self.request_json("POST", "/api/tasks", {"title": "  "})
        self.assertEqual(status, 400)
        self.assertIn("Title", error["error"])

        status, created = self.request_json(
            "POST",
            "/api/tasks",
            {"title": "  Python API test  ", "dueDate": None},
        )
        self.assertEqual(status, 201)
        self.assertEqual(created["title"], "Python API test")
        self.assertEqual(created["project"], "Personal")

        status, updated = self.request_json(
            "PATCH",
            f"/api/tasks/{created['id']}",
            {"status": "done"},
        )
        self.assertEqual(status, 200)
        self.assertEqual(updated["status"], "done")

        saved_tasks = json.loads(self.data_file.read_text(encoding="utf-8"))
        saved_task = next(task for task in saved_tasks if task["id"] == created["id"])
        self.assertEqual(saved_task["status"], "done")

        status, _ = self.request_json("DELETE", f"/api/tasks/{created['id']}")
        self.assertEqual(status, 204)
        status, error = self.request_json(
            "PATCH",
            f"/api/tasks/{created['id']}",
            {"status": "todo"},
        )
        self.assertEqual(status, 404)
        self.assertEqual(error["error"], "Task not found.")


if __name__ == "__main__":
    unittest.main()
