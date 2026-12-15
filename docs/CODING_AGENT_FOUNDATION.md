# Persistent Coding Agent — Foundation

This work is being added to the existing `Lidar4/ai-android-agent-123456` repository. The default branch is not modified by this feature branch.

## What exists in this foundation

- An authenticated backend API for creating and reading coding tasks.
- A file-backed task store that writes through a temporary file and atomic rename.
- Checkpoint updates with task status, summary, attempt count, and structured checkpoint data.
- A Gemini-backed planning endpoint that stores its plan and leaves the task paused for review.
- A backend retry scheduler that detects Gemini quota/rate-limit failures, honors a provider retry hint when present (otherwise uses bounded exponential backoff), and automatically retries planning. Retries are capped at 10 attempts per task.
- Android task status refresh using the saved task ID.
- Browser-based task client served by the backend at `/`.
- Optional Telegram webhook bot with a Telegram user-ID allowlist, task creation, status, list, and cancel commands.
- Backend type-check and unit-test workflow.
- Environment-variable template and a non-root production Docker image.
- Android Compose screen for submitting coding tasks, viewing a generated plan, and manually re-queuing a saved task. The backend URL and bearer token are session-only UI state.

## API outline

All `/coding/*` routes require `Authorization: Bearer <AGENT_API_TOKEN>`.

- `GET /health` — liveness check; no secret is returned.
- `POST /coding/tasks` — body: `{"prompt":"..."}`; creates a queued task.
- `GET /coding/tasks` — lists saved tasks.
- `GET /coding/tasks/:id` — returns one task.
- `POST /coding/tasks/:id/checkpoint` — saves status/checkpoint/summary/attempt count.
- `POST /coding/tasks/:id/plan` — asks Gemini for a structured plan and saves it as paused.
- `POST /coding/tasks/:id/resume` — returns a paused/failed task to the queue.
- `POST /coding/tasks/:id/cancel` — marks a task cancelled.


## Gemini API key and backend setup

1. Create or copy a Gemini API key in [Google AI Studio API keys](https://aistudio.google.com/app/apikey). Google AI Studio provides the key; this repository cannot read it from the user's Google account.
2. Deploy the backend container from `android-agent/backend/Dockerfile` to a hosting provider that supports Docker, HTTPS, environment variables/secrets, and persistent storage.
3. In the hosting provider's private Environment Variables / Secrets settings, set:
   - `GEMINI_API_KEY` = the key copied from Google AI Studio.
   - `AGENT_API_TOKEN` = a separate long random secret (at least 32 random bytes).
   - `AGENT_DATA_DIR` = `/app/data`.
   - `GEMINI_MODEL` = `gemini-2.5-flash` (or another model enabled for the key).
4. Attach a persistent disk/volume mounted at `/app/data`, then deploy/restart the service.
5. Confirm the public HTTPS URL responds with `{"status":"ok"}` at `/health`.
6. In the Android app or browser client, use only the backend HTTPS URL and `AGENT_API_TOKEN`. Do not enter the Gemini key in the app, APK, browser, GitHub source, screenshots, or chat.
7. Optional Telegram setup: create a bot with BotFather, then set `TELEGRAM_BOT_TOKEN`, a separate random `TELEGRAM_WEBHOOK_SECRET`, and your own numeric `TELEGRAM_ALLOWED_USER_IDS` in the host secret manager. Keep the allowlist restricted to your Telegram account because the current task store is shared. Register the webhook with Telegram's `setWebhook` API using `https://YOUR_BACKEND/telegram/webhook` and the same `secret_token`. The bot supports `/myid` (to discover your own numeric user ID before allowlisting), `/help`, `/tasks`, `/status TASK_ID`, `/cancel TASK_ID`, and plain-text task submission.

The Gemini key may be subject to free-tier rate limits and paid usage/billing depending on Google's current account, model, and quota rules. Check AI Studio's Usage page before increasing usage. Never share the key in this repository or in a public issue.

## Google AI Studio and this repository

Google AI Studio Build mode can import an existing GitHub repository and supports GitHub synchronization for supported projects. That does not mean it can automatically write a secret into this separately hosted Docker backend. AI Studio's native Android Build environment is client-side; server-side secret storage/runtime is not available inside that Android project mode. Its managed Gemini secret applies to an AI Studio-hosted app, not automatically to this backend container.

For this mixed Android + Node.js backend repository, use AI Studio as an optional code assistant only after importing the correct feature branch and reviewing its supported project structure. Do not let it replace the repository, create a duplicate, or push changes to `main`. Configure `GEMINI_API_KEY` in the actual backend hosting provider's secret settings.

## Important limitations

1. The JSON task store is suitable for a single backend process on a host with a persistent writable disk. It is not a distributed database and must not be shared by multiple replicas.
2. If the hosting platform has an ephemeral filesystem, task data disappears on restart. Production hosting must mount persistent storage or replace this store with managed PostgreSQL/SQLite storage.
3. The planner does not edit repository files, run shell commands, commit, open pull requests, or build APKs. The retry scheduler only retries Gemini planning after quota/rate-limit pauses; it does not resume code execution because a coding worker does not exist yet.
4. The browser and Telegram clients are task-control interfaces, not code-execution agents. Telegram requires the owner to configure a bot token, webhook secret, and allowlisted Telegram user ID.
5. GitHub Actions runners are temporary. Multi-day work must persist checkpoints outside a runner and start a fresh bounded job to resume; keeping one runner alive for days is not a reliable design.
6. A real coding executor must run in an isolated, resource-limited worker with a repository allowlist, branch-only writes, timeouts, output limits, and human approval for releases, deployment, destructive changes, and merges.
7. Keep `AGENT_API_TOKEN`, `GEMINI_API_KEY`, and any GitHub credential in the backend host's secret manager. Never put them in source, logs, browser storage, or an APK.
8. The quota retry scheduler runs inside the backend process every 15 seconds. The host must keep an instance running for prompt retries. On a scale-to-zero host, configure a minimum instance or external scheduler; persisted `retryAt` lets a restarted process catch up.

## Next implementation phases

1. Replace local JSON persistence with a managed persistent database and migration strategy.
2. Add a repository allowlist and least-privilege GitHub App integration.
3. Add isolated checkout/edit/test workers that can only work on a feature branch.
4. Add a bounded execution loop with tool-call limits, timeouts, budget controls, and checkpoints after each step.
5. Quota-aware automatic planning retry is implemented; a full coding-worker resume scheduler still depends on the missing code execution worker.
6. Extend the Android screen with task history/status polling; then add Web/Telegram clients if needed.
7. Add end-to-end tests, then produce a debug APK after the Android integration is complete.
