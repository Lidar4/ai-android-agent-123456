import { randomUUID, timingSafeEqual } from "node:crypto";
import { resolve } from "node:path";
import express, { type NextFunction, type Request, type Response } from "express";
import { GoogleGenerativeAI } from "@google/generative-ai";
import { TASK_STATUSES, TaskStore, type CodingPlan, type CodingTask, type TaskStatus } from "./task-store.js";

const app = express();
app.disable("x-powered-by");
app.use(express.json({ limit: "1mb" }));

const store = new TaskStore(resolve(process.env.AGENT_DATA_DIR || "./data", "coding-tasks.json"));
const apiToken = process.env.AGENT_API_TOKEN || "";
const port = Number(process.env.PORT || 8787);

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

function parsePlan(raw: string): CodingPlan {
  const cleaned = raw.trim().replace(/^\x60\x60\x60(?:json)?\s*/i, "").replace(/\s*\x60\x60\x60$/, "");
  const value: unknown = JSON.parse(cleaned);
  if (!value || typeof value !== "object") throw new Error("Model returned an invalid plan");
  const plan = value as Partial<CodingPlan>;
  if (typeof plan.summary !== "string" || !Array.isArray(plan.steps) || !Array.isArray(plan.risks)) {
    throw new Error("Model plan is missing required fields");
  }
  if (plan.steps.length > 30 || plan.risks.length > 20) throw new Error("Model plan exceeds safety limits");
  for (const step of plan.steps) {
    if (!step || typeof step.id !== "string" || typeof step.title !== "string" ||
        typeof step.description !== "string" || !Array.isArray(step.expectedFiles) ||
        !step.expectedFiles.every((item) => typeof item === "string") ||
        !Array.isArray(step.validation) ||
        !step.validation.every((item) => typeof item === "string")) {
      throw new Error("Model returned a malformed plan step");
    }
  }
  return {
    summary: plan.summary.slice(0, 4000),
    steps: plan.steps,
    risks: plan.risks.filter((item): item is string => typeof item === "string").slice(0, 20),
    requiresApproval: plan.requiresApproval !== false,
  };
}

app.get("/health", (_req, res) => {
  res.json({ status: "ok", service: "ai-android-agent-backend", codingAgent: "foundation" });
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
    const updated = await store.update(task.id, { status: "queued", lastError: undefined });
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
    await store.update(task.id, { status: "planning", lastError: undefined, attempts: task.attempts + 1 });
    const model = new GoogleGenerativeAI(process.env.GEMINI_API_KEY).getGenerativeModel({
      model: process.env.GEMINI_MODEL || "gemini-2.5-flash",
      generationConfig: { responseMimeType: "application/json", temperature: 0.2 },
    });
    let result;
    try {
      result = await model.generateContent([
        "You are a cautious senior software engineer planning work inside one existing GitHub repository.",
        "Return JSON only with keys: summary, steps, risks, requiresApproval.",
        "Each step must have: id, title, description, expectedFiles (array), validation (array).",
        "Do not claim files were inspected or changed. Do not propose secrets in source, destructive actions, public deployment, or direct commits to the default branch.",
        "Break work into small resumable steps. Mark requiresApproval true for risky or irreversible operations.",
        `Original task: ${task.prompt}`,
        `Last saved checkpoint: ${JSON.stringify(task.checkpoint || {})}`,
      ].join("\n\n"));
    } catch (providerError) {
      const detail = providerError instanceof Error ? providerError.message : "Provider request failed";
      const paused = await store.update(task.id, { status: "paused", lastError: detail.slice(0, 2000) });
      res.status(503).json({ error: "AI provider unavailable; task saved as paused", task: paused });
      return;
    }
    try {
      const plan = parsePlan(result.response.text());
      const updated = await store.update(task.id, { status: "paused", plan, summary: plan.summary });
      res.json({ task: updated, plan, note: "Plan saved. Execution is not enabled in this foundation phase." });
    } catch (validationError) {
      const detail = validationError instanceof Error ? validationError.message : "Invalid model plan";
      const paused = await store.update(task.id, { status: "paused", lastError: detail.slice(0, 2000) });
      res.status(502).json({ error: "AI returned an invalid plan; task saved as paused", task: paused });
    }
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
