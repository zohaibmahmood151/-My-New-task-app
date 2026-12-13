import json
import os
import re
import tempfile
import threading
import uuid
from datetime import date, datetime, timedelta, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import unquote, urlsplit


PROJECT_ROOT = Path(__file__).resolve().parent.parent
DATA_FILE = Path(os.environ.get("TASKS_FILE", PROJECT_ROOT / "server" / "data" / "tasks.json"))
PORT = int(os.environ.get("PORT", "3001"))
HOST = os.environ.get("HOST", "127.0.0.1")
MAX_BODY_SIZE = 16 * 1024
ALLOWED_STATUSES = {"todo", "in-progress", "done"}
ALLOWED_PRIORITIES = {"low", "medium", "high"}
EDITABLE_FIELDS = {"title", "description", "status", "priority", "project", "dueDate"}
DATE_PATTERN = re.compile(r"^\d{4}-\d{2}-\d{2}$")
DATA_LOCK = threading.RLock()


def current_timestamp():
    return datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def create_seed_tasks():
    today = date.today()

    def due_date(days):
        return (today + timedelta(days=days)).isoformat()

    examples = [
        {
            "title": "Review the brand refresh concepts",
            "description": "Share feedback on the latest directions before the team sync.",
            "status": "in-progress",
            "priority": "high",
            "project": "Design",
            "dueDate": due_date(0),
        },
        {
            "title": "Prepare notes for the product sync",
            "description": "Pull together the open questions and last week’s decisions.",
            "status": "todo",
            "priority": "medium",
            "project": "Work",
            "dueDate": due_date(0),
        },
        {
            "title": "Send the project update",
            "description": "A quick progress update for everyone on the team.",
            "status": "todo",
            "priority": "low",
            "project": "Work",
            "dueDate": due_date(1),
        },
        {
            "title": "Book a table for Friday",
            "description": "Find somewhere new for dinner with friends.",
            "status": "todo",
            "priority": "low",
            "project": "Personal",
            "dueDate": due_date(2),
        },
        {
            "title": "Tidy up the component library",
            "description": "Document the latest button and input variants.",
            "status": "done",
            "priority": "medium",
            "project": "Design",
            "dueDate": due_date(0),
        },
        {
            "title": "Plan next week’s priorities",
            "description": "",
            "status": "todo",
            "priority": "medium",
            "project": "Personal",
            "dueDate": due_date(3),
        },
    ]
    created_at = current_timestamp()
    return [{"id": str(uuid.uuid4()), "createdAt": created_at, **task} for task in examples]


def write_tasks(tasks):
    DATA_FILE.parent.mkdir(parents=True, exist_ok=True)
    temporary_file = None
    try:
        with tempfile.NamedTemporaryFile(
            mode="w",
            encoding="utf-8",
            dir=DATA_FILE.parent,
            prefix=f"{DATA_FILE.name}.",
            suffix=".tmp",
            delete=False,
        ) as file:
            temporary_file = Path(file.name)
            json.dump(tasks, file, ensure_ascii=False, indent=2)
            file.write("\n")
        os.replace(temporary_file, DATA_FILE)
    finally:
        if temporary_file is not None:
            temporary_file.unlink(missing_ok=True)


def ensure_data_file():
    DATA_FILE.parent.mkdir(parents=True, exist_ok=True)
    if not DATA_FILE.exists():
        write_tasks(create_seed_tasks())


def read_tasks():
    ensure_data_file()
    with DATA_FILE.open(encoding="utf-8") as file:
        tasks = json.load(file)
    if not isinstance(tasks, list):
        raise ValueError("The task data file must contain a JSON array.")
    return tasks


def validate_task_fields(payload, partial=False):
    if not isinstance(payload, dict):
        return "A task object is required."
    if not set(payload).issubset(EDITABLE_FIELDS):
        return "Task contains unsupported fields."
    if partial and not payload:
        return "At least one editable task field is required."

    if not partial or "title" in payload:
        title = payload.get("title")
        if not isinstance(title, str) or not title.strip() or len(title.strip()) > 120:
            return "Title must be between 1 and 120 characters."
    if "description" in payload:
        description = payload["description"]
        if not isinstance(description, str) or len(description) > 500:
            return "Description must be 500 characters or fewer."
    if "status" in payload:
        status = payload["status"]
        if not isinstance(status, str) or status not in ALLOWED_STATUSES:
            return "Status must be todo, in-progress, or done."
    if "priority" in payload:
        priority = payload["priority"]
        if not isinstance(priority, str) or priority not in ALLOWED_PRIORITIES:
            return "Priority must be low, medium, or high."
    if "project" in payload:
        project = payload["project"]
        if not isinstance(project, str) or not project.strip() or len(project.strip()) > 40:
            return "Project must be between 1 and 40 characters."
    if "dueDate" in payload and payload["dueDate"] is not None:
        due_date = payload["dueDate"]
        if not isinstance(due_date, str) or not DATE_PATTERN.fullmatch(due_date):
            return "Due date must be a valid YYYY-MM-DD date or null."
        try:
            datetime.strptime(due_date, "%Y-%m-%d")
        except ValueError:
            return "Due date must be a valid YYYY-MM-DD date or null."
    return None


class TaskRequestHandler(BaseHTTPRequestHandler):
    server_version = "DaymarkPython/1.0"
    sys_version = ""

    def log_message(self, format_string, *args):
        print(f"{self.address_string()} - {format_string % args}")

    def send_json(self, status_code, payload=None):
        body = b"" if payload is None else json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status_code)
        if payload is not None:
            self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        if body:
            self.wfile.write(body)

    def read_json_body(self):
        try:
            content_length = int(self.headers.get("Content-Length", "0"))
        except ValueError as error:
            raise ValueError("Content-Length must be a valid integer.") from error
        if content_length < 0 or content_length > MAX_BODY_SIZE:
            raise ValueError("Request body must be 16 KB or smaller.")
        try:
            return json.loads(self.rfile.read(content_length))
        except (UnicodeDecodeError, json.JSONDecodeError) as error:
            raise ValueError("Request body must contain valid JSON.") from error

    def handle_data_error(self, error):
        print(f"Task data error: {error}")
        if not self.wfile.closed:
            self.send_json(500, {"error": "An unexpected server error occurred."})

    def do_GET(self):
        path = urlsplit(self.path).path
        if path == "/api/health":
            self.send_json(200, {"status": "ok"})
            return
        if path != "/api/tasks":
            self.send_json(404, {"error": "Route not found."})
            return
        try:
            with DATA_LOCK:
                self.send_json(200, read_tasks())
        except (OSError, json.JSONDecodeError, ValueError) as error:
            self.handle_data_error(error)

    def do_POST(self):
        if urlsplit(self.path).path != "/api/tasks":
            self.send_json(404, {"error": "Route not found."})
            return
        try:
            payload = self.read_json_body()
        except ValueError as error:
            self.send_json(400, {"error": str(error)})
            return
        validation_error = validate_task_fields(payload)
        if validation_error:
            self.send_json(400, {"error": validation_error})
            return

        task = {
            "id": str(uuid.uuid4()),
            "title": payload["title"].strip(),
            "description": payload.get("description", "").strip(),
            "status": payload.get("status", "todo"),
            "priority": payload.get("priority", "medium"),
            "project": payload.get("project", "Personal").strip(),
            "dueDate": payload.get("dueDate"),
            "createdAt": current_timestamp(),
        }
        try:
            with DATA_LOCK:
                tasks = read_tasks()
                tasks.insert(0, task)
                write_tasks(tasks)
            self.send_json(201, task)
        except (OSError, json.JSONDecodeError, ValueError) as error:
            self.handle_data_error(error)

    def do_PATCH(self):
        task_id = self.task_id_from_path()
        if task_id is None:
            self.send_json(404, {"error": "Route not found."})
            return
        try:
            payload = self.read_json_body()
        except ValueError as error:
            self.send_json(400, {"error": str(error)})
            return
        validation_error = validate_task_fields(payload, partial=True)
        if validation_error:
            self.send_json(400, {"error": validation_error})
            return

        updates = dict(payload)
        for field in ("title", "description", "project"):
            if field in updates:
                updates[field] = updates[field].strip()

        try:
            with DATA_LOCK:
                tasks = read_tasks()
                task = next((item for item in tasks if item.get("id") == task_id), None)
                if task is None:
                    self.send_json(404, {"error": "Task not found."})
                    return
                updated_task = {**task, **updates, "updatedAt": current_timestamp()}
                tasks[tasks.index(task)] = updated_task
                write_tasks(tasks)
            self.send_json(200, updated_task)
        except (OSError, json.JSONDecodeError, ValueError) as error:
            self.handle_data_error(error)

    def do_DELETE(self):
        task_id = self.task_id_from_path()
        if task_id is None:
            self.send_json(404, {"error": "Route not found."})
            return
        try:
            with DATA_LOCK:
                tasks = read_tasks()
                remaining_tasks = [task for task in tasks if task.get("id") != task_id]
                if len(remaining_tasks) == len(tasks):
                    self.send_json(404, {"error": "Task not found."})
                    return
                write_tasks(remaining_tasks)
            self.send_json(204)
        except (OSError, json.JSONDecodeError, ValueError) as error:
            self.handle_data_error(error)

    def task_id_from_path(self):
        path = urlsplit(self.path).path
        prefix = "/api/tasks/"
        if not path.startswith(prefix) or not path[len(prefix):]:
            return None
        return unquote(path[len(prefix):])


def create_server(host=HOST, port=PORT):
    ensure_data_file()
    server = ThreadingHTTPServer((host, port), TaskRequestHandler)
    server.daemon_threads = True
    return server


def main():
    server = create_server()
    print(f"Python task API listening on http://{HOST}:{server.server_port}")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
