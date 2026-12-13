# Daymark

A personal task manager with a React + TypeScript frontend and a Node.js/Express API. Tasks are stored in a local JSON file and persist between runs.

## Requirements

- Node.js 20.19+ or 22.12+
- npm
- Python 3.8+ (optional, for the Python backend)

## Run locally

```sh
npm install
npm run dev
```

Open the Vite URL printed in the terminal (usually `http://localhost:5173`). The dev command starts the API on port `3001` and proxies `/api` requests from the frontend.

The API seeds a few example tasks on its first run and saves your changes in `server/data/tasks.json`. That file is ignored by Git.

## Use the Python backend

The optional standard-library Python backend implements the same API and shares the same task file with Node.js. Stop the Node development server first, then run:

```sh
npm run dev:python
```

This starts the Python API and the same Vite frontend. Use either backend at a time; both use port `3001` and the same task data.

## Production build

```sh
npm run build
```

Run the Node API integration tests, Python API tests, and linter with `npm test`, `npm run test:python`, and `npm run lint`.

Run the API on its own with `npm start`. It listens on port `3001` by default; set `PORT` to use another port.

## API

- `GET /api/health` — check the API
- `GET /api/tasks` — list tasks
- `POST /api/tasks` — create a task
- `PATCH /api/tasks/:id` — update a task
- `DELETE /api/tasks/:id` — delete a task

Tasks support a title, description, project, due date, priority, and status (`todo`, `in-progress`, or `done`).
