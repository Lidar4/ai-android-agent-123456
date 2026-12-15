# AI Android Agent Backend

This backend hosts the persistent coding-agent foundation. It accepts tasks, saves checkpoints, and can ask Gemini to create a structured plan. It does **not** yet edit repository source files or execute builds.

## Requirements

- Node.js 22+
- A backend host with HTTPS and private environment-variable/secret settings
- A long random `AGENT_API_TOKEN`
- Optional Gemini API key for planning
- Optional Supabase project for managed task persistence

## Local setup

From this directory:

```sh
npm install
cp .env.example .env
```

Set secrets in the host environment (or local ignored `.env`): `AGENT_API_TOKEN`, optionally `GEMINI_API_KEY`, and for Supabase `SUPABASE_URL` plus `SUPABASE_SECRET_KEY`. Never commit `.env` or put these values in an Android APK.

### Supabase setup

1. In Supabase SQL Editor, run `supabase/migrations/202612160001_create_coding_tasks.sql` from the repository root.
2. In the backend host's private secrets, set:
   - `SUPABASE_URL=https://YOUR_PROJECT.supabase.co` (project root; do not append `/rest/v1/`).
   - `SUPABASE_SECRET_KEY=sb_secret_...` (server only).
   - `SUPABASE_TASKS_TABLE=coding_tasks` (optional; this is the default).
3. Set `GEMINI_API_KEY` and `AGENT_API_TOKEN` separately.
4. Restart/redeploy the backend and check `/health`.

When Supabase URL or key is configured, the service selects Supabase storage. If neither is configured, it falls back to the local JSON store for development. If only one is configured, startup fails rather than silently falling back. The legacy `SUPABASE_SERVICE_ROLE_KEY` variable is accepted as an alternative to `SUPABASE_SECRET_KEY`.

The migration enables RLS and intentionally creates no client-facing policies. The backend uses the secret key, which must never be exposed to a browser, mobile app, source control, logs, or chat. Do not use the publishable key as the backend credential.

## Run and test

```sh
npm run typecheck
npm test
npm run build
npm run dev
```

The service listens on port 8787 by default. The local JSON fallback writes under `AGENT_DATA_DIR` (default `./data`).

## API

All `/coding/*` routes require `Authorization: Bearer YOUR_AGENT_API_TOKEN`.

| Method | Path | Purpose |
|---|---|---|
| GET | `/health` | Public liveness check |
| POST | `/coding/tasks` | Create a task |
| GET | `/coding/tasks` | List tasks |
| GET | `/coding/tasks/:id` | Read a task |
| POST | `/coding/tasks/:id/checkpoint` | Save status/checkpoint |
| POST | `/coding/tasks/:id/plan` | Ask Gemini to create and save a plan |
| POST | `/coding/tasks/:id/resume` | Re-queue a task |
| POST | `/coding/tasks/:id/cancel` | Cancel a task |

## Current limits

- Supabase persists task records, but does not provide the missing coding execution worker.
- The retry scheduler runs inside the backend process. Keep an instance running for timely retries.
- The JSON fallback is single-process only and needs persistent disk; use Supabase for managed persistence.
- A resume request only queues/re-plans; it does not edit repository files, run tests, commit, open PRs, or build APKs.
- Do not expose the backend publicly without HTTPS, a strong token, and hosting-level rate limiting.
