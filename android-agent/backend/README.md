# AI Android Agent Backend

This backend hosts the first persistent coding-agent foundation. It accepts tasks, saves checkpoints, and can ask Gemini to create a structured plan. It does **not** yet edit repository source files or execute builds.

## Requirements

- Node.js 22+
- A backend host with a persistent writable disk
- A long random `AGENT_API_TOKEN`
- Optional Gemini API key for the planning endpoint

## Local setup

From this directory:

```sh
npm install
cp .env.example .env
```

Set `AGENT_API_TOKEN` and (optionally) `GEMINI_API_KEY` in `.env`. Do not commit `.env` or place these values in an Android APK.

Start and check:

```sh
npm run typecheck
npm test
npm run dev
```

The service listens on port 8787 by default. Set `AGENT_DATA_DIR` to a persistent directory on the host. The `data/` directory is ignored by Git.

## API

All `/coding/*` routes require:

```http
Authorization: Bearer YOUR_AGENT_API_TOKEN
Content-Type: application/json
```

| Method | Path | Purpose |
|---|---|---|
| GET | `/health` | Public liveness check |
| POST | `/coding/tasks` | Create a task with `{"prompt":"..."}` |
| GET | `/coding/tasks` | List tasks |
| GET | `/coding/tasks/:id` | Read a task |
| POST | `/coding/tasks/:id/checkpoint` | Save status/checkpoint/summary/attempts |
| POST | `/coding/tasks/:id/plan` | Ask Gemini to create and save a plan |
| POST | `/coding/tasks/:id/resume` | Put a paused/failed task back in the queue |
| POST | `/coding/tasks/:id/cancel` | Mark a task cancelled |

Example:

```sh
curl -X POST http://localhost:8787/coding/tasks \
  -H "Authorization: Bearer $AGENT_API_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"prompt":"Inspect the existing app and propose a small, testable improvement."}'
```

Then call `POST /coding/tasks/{id}/plan` using the returned task ID. The planner saves its plan and pauses for review. If Gemini is not configured, the task remains saved.

## Storage and operational limits

- JSON storage is atomic for writes within one Node.js process, but it is not a multi-process database.
- Use one backend replica and a persistent disk. Do not deploy this JSON store on an ephemeral filesystem.
- For multi-instance production, migrate to PostgreSQL or another managed transactional database.
- A resume request only queues the task; there is no background coding worker or automatic quota-reset scheduler in this foundation.
- Do not expose the backend publicly without HTTPS, a strong token, and hosting-level rate limiting.
