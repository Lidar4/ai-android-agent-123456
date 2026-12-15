# Persistent Coding Agent — Foundation

This work is being added to the existing `Lidar4/ai-android-agent-123456` repository on a feature branch. The default branch is not modified by this feature.

## What exists

- Authenticated backend API for creating, reading, updating, and cancelling coding tasks.
- Local atomic JSON task store for development.
- Optional Supabase-backed task store for persistent managed database storage.
- Supabase SQL migration at `supabase/migrations/202612160001_create_coding_tasks.sql`.
- Gemini-backed planning endpoint and quota-aware planning retry scheduler.
- Android and browser task-control interfaces.
- Optional Telegram webhook scaffold.
- Backend type-check, unit-test, and Docker build workflow.

## Supabase configuration

Run the SQL migration in the Supabase SQL Editor, then configure the backend host secrets:

- `SUPABASE_URL`: project root URL, e.g. `https://YOUR_PROJECT.supabase.co` (not the `/rest/v1/` endpoint).
- `SUPABASE_SECRET_KEY`: Supabase `sb_secret_...` key, backend only.
- `SUPABASE_TASKS_TABLE`: optional; defaults to `coding_tasks`.
- `GEMINI_API_KEY`: Gemini key for planning.
- `AGENT_API_TOKEN`: separate long random bearer token for the app/backend API.

The legacy `SUPABASE_SERVICE_ROLE_KEY` environment variable is accepted as a migration path. Do not use the publishable key as a backend secret. Supabase RLS is enabled on the task table with no client policies; the backend secret key has elevated access and must never be shipped to the browser or APK. If Supabase URL or key is configured, the backend selects Supabase; if only one is present, startup fails. With neither configured, local JSON storage remains available for development.

## Important limitations

1. Supabase integration persists task records and checkpoints; it does not add the missing repository-editing worker.
2. The planner does not edit repository files, run shell commands, commit, open pull requests, or build APKs.
3. The retry scheduler runs inside the backend process every 15 seconds. Hosting must keep an instance running for timely retries.
4. A real coding executor still requires an isolated, resource-limited worker, repository allowlist, branch-only writes, timeouts, output limits, and approval gates.
5. Keep all API keys and tokens in the hosting provider's secret manager. Never put them in source, logs, browser storage, screenshots, or an APK.
6. Supabase secret/service-role credentials bypass RLS and must be treated as root-level backend secrets.

## Next phases

1. Deploy/configure backend hosting and apply the Supabase migration.
2. Verify Supabase connectivity and task CRUD using non-secret health/diagnostic checks.
3. Add a least-privilege GitHub App integration.
4. Add isolated checkout/edit/test workers with bounded execution and resumable checkpoints.
5. Add end-to-end tests and verify the Android client against the deployed backend.
