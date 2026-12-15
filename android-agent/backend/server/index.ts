import { randomUUID, timingSafeEqual } from "node:crypto";
import { resolve } from "node:path";
import express, { type NextFunction, type Request, type Response } from "express";
import { TASK_STATUSES, TaskStore, type CodingTask, type TaskStatus, type TaskStorePort } from "./task-store.js";
import { SupabaseTaskStore } from "./supabase-task-store.js";
import { generateTaskPlan } from "./planner.js";
import { startRetryScheduler } from "./retry-scheduler.js";
import { handleTelegramUpdate } from "./telegram.js";

const app = express();
app.disable("x-powered-by");
app.use(express.json({ limit: "1mb" }));
app.use(express.static(resolve(process.cwd(), "web"), { index: "index.html" }));

const useSupabase = Boolean(process.env.SUPABASE_URL || process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY);
const store: TaskStorePort = useSupabase
  ? SupabaseTaskStore.fromEnvironment()
  : new TaskStore(resolve(process.env.AGENT_DATA_DIR || "./data", "coding-tasks.json"));
const apiToken = process.env.AGENT_API_TOKEN || "";
const port = Number(process.env.PORT || 8787);
const stopRetryScheduler = startRetryScheduler(store);

function safeTokenMatch(candidate: string, expected: string): boolean {
  const left = Buffer.from(candidate);
  const right = Buffer.from(expected);
  return left.length === right.length && timingSafeEqual(left, right);
}

function requireAgentToken(req: Request, res: Response, next: NextFunction): void {
  if (!apiToken) {
    res.status(503).json({ error: "Backend authentication is not configured" });
    return;
  }
  const authorization = req.header("authorization") || "";
  const candidate = authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
  if (!candidate || !safeTokenMatch(candidate, apiToken)) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }
  next();
}


app.get("/health", (_req, res) => {
  res.json({ status: "ok", service: "ai-android-agent-backend", codingAgent: "foundation" });
});

app.post("/telegram/webhook", (req, res) => {
  const secret = process.env.TELEGRAM_WEBHOOK_SECRET || "";
  if (!secret || !process.env.TELEGRAM_BOT_TOKEN || !process.env.TELEGRAM_ALLOWED_USER_IDS) {
    res.status(503).json({ error: "Telegram integration is not fully configured" });
    return;
  }
  const candidate = req.header("x-telegram-bot-api-secret-token") || "";
  if (!safeTokenMatch(candidate, secret)) {
    res.status(401).json({ error: "Unauthorized Telegram webhook" });
    return;
  }
  res.sendStatus(200);
  void handleTelegramUpdate(req.body, store).catch((error) => {
    const message = error instanceof Error ? error.message : "Unknown Telegram handler error";
    console.error("Telegram update failed:", message.slice(0, 500));
  });
});

app.use("/coding", requireAgentToken);

app.post("/coding/tasks", async (req, res, next) => {
  try {
    const prompt = typeof req.body?.prompt === "string" ? req.body.prompt.trim() : "";
    if (!prompt || prompt.length > 20000) {
      res.status(400).json({ error: "prompt must contain 1 to 20000 characters" });
      return;
    }
    const now = new Date().toISOString();
    const task: CodingTask = { id: randomUUID(), prompt, status: "queued", createdAt: now, updatedAt: now, attempts: 0 };
    await store.create(task);
    res.status(201).json({ task });
  } catch (error) {
    next(error);
  }
});

app.get("/coding/tasks", async (_req, res, next) => {
  try {
    res.json({ tasks: await store.list() });
  } catch (error) {
    next(error);
  }
});

app.get("/coding/tasks/:id", async (req, res, next) => {
  try {
    const task = await store.get(req.params.id);
    if (!task) {
      res.status(404).json({ error: "Task not found" });
      return;
    }
    res.json({ task });
  } catch (error) {
    next(error);
  }
});

app.post("/coding/tasks/:id/resume", async (req, res, next) => {
  try {
    const task = await store.get(req.params.id);
    if (!task) {
      res.status(404).json({ error: "Task not found" });
      return;
    }
    if (task.status === "completed" || task.status === "cancelled") {
      res.status(409).json({ error: `A ${task.status} task cannot be resumed` });
      return;
    }
    const updated = await store.update(task.id, { status: "queued", lastError: undefined, retryAt: undefined });
    res.json({ task: updated, note: "Task queued for a worker. Automatic execution is not enabled yet." });
  } catch (error) {
    next(error);
  }
});

app.post("/coding/tasks/:id/cancel", async (req, res, next) => {
  try {
    const task = await store.get(req.params.id);
    if (!task) {
      res.status(404).json({ error: "Task not found" });
      return;
    }
    if (task.status === "completed") {
      res.status(409).json({ error: "A completed task cannot be cancelled" });
      return;
    }
    const updated = await store.update(task.id, { status: "cancelled" });
    res.json({ task: updated });
  } catch (error) {
    next(error);
  }
});

app.post("/coding/tasks/:id/checkpoint", async (req, res, next) => {
  try {
    const status = req.body?.status as TaskStatus | undefined;
    const checkpoint = req.body?.checkpoint;
    if (status && !TASK_STATUSES.includes(status)) {
      res.status(400).json({ error: "Invalid task status" });
      return;
    }
    if (checkpoint !== undefined && (!checkpoint || typeof checkpoint !== "object" || Array.isArray(checkpoint))) {
      res.status(400).json({ error: "checkpoint must be a JSON object" });
      return;
    }
    const patch = {
      ...(status ? { status } : {}),
      ...(checkpoint !== undefined ? { checkpoint } : {}),
      ...(typeof req.body?.summary === "string" ? { summary: req.body.summary.slice(0, 4000) } : {}),
      ...(typeof req.body?.lastError === "string" ? { lastError: req.body.lastError.slice(0, 2000) } : {}),
      ...(Number.isInteger(req.body?.attempts) && req.body.attempts >= 0 ? { attempts: req.body.attempts } : {}),
    };
    const task = await store.update(req.params.id, patch);
    if (!task) {
      res.status(404).json({ error: "Task not found" });
      return;
    }
    res.json({ task });
  } catch (error) {
    next(error);
  }
});

app.post("/coding/tasks/:id/plan", async (req, res, next) => {
  try {
    const task = await store.get(req.params.id);
    if (!task) {
      res.status(404).json({ error: "Task not found" });
      return;
    }
    if (!process.env.GEMINI_API_KEY) {
      res.status(503).json({ error: "GEMINI_API_KEY is not configured; task remains saved" });
      return;
    }
    if (task.status === "completed" || task.status === "cancelled") {
      res.status(409).json({ error: `A ${task.status} task cannot be planned` });
      return;
    }
    const updated = await generateTaskPlan(store, task);
    if (!updated) {
      res.status(404).json({ error: "Task not found" });
      return;
    }
    if (updated.retryAt) {
      res.status(429).json({
        error: "Gemini quota/rate limit reached; automatic planning retry is scheduled",
        retryAt: updated.retryAt,
        task: updated,
      });
      return;
    }
    if (updated.lastError) {
      res.status(502).json({ error: "AI planning failed; task is saved and paused", task: updated });
      return;
    }
    res.json({ task: updated, plan: updated.plan, note: "Plan saved. Repository code execution is not enabled yet." });
  } catch (error) {
    next(error);
  }
});

app.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
  const message = error instanceof Error ? error.message : "Unexpected server error";
  res.status(500).json({ error: "Internal server error", detail: process.env.NODE_ENV === "development" ? message : undefined });
});

app.listen(port, "0.0.0.0", () => {
  console.log(`AI Android Agent backend listening on port ${port}`);
});

process.on("SIGTERM", () => { stopRetryScheduler(); process.exit(0); });
process.on("SIGINT", () => { stopRetryScheduler(); process.exit(0); });
