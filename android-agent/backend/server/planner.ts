import { GoogleGenerativeAI } from "@google/generative-ai";
import { parseCodingPlan } from "./plan.js";
import { retryDelayMs } from "./quota.js";
import type { CodingTask, TaskStorePort } from "./task-store.js";

export async function generateTaskPlan(store: TaskStorePort, task: CodingTask): Promise<CodingTask | undefined> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw new Error("GEMINI_API_KEY is not configured");
  if (task.attempts >= 10) {
    return store.update(task.id, { status: "paused", retryAt: undefined, lastError: "Automatic retry limit reached. Resume manually after checking provider quota." });
  }
  const attempts = task.attempts + 1;
  await store.update(task.id, { status: "planning", lastError: undefined, retryAt: undefined, attempts });
  try {
    const model = new GoogleGenerativeAI(apiKey).getGenerativeModel({
      model: process.env.GEMINI_MODEL || "gemini-2.5-flash",
      generationConfig: { responseMimeType: "application/json", temperature: 0.2 },
    });
    const result = await model.generateContent([
      "You are a cautious senior software engineer planning work inside one existing GitHub repository.",
      "Return JSON only with keys: summary, steps, risks, requiresApproval.",
      "Each step must have: id, title, description, expectedFiles (array), validation (array).",
      "Do not claim files were inspected or changed. Do not propose secrets in source, destructive actions, public deployment, or direct commits to the default branch.",
      "Break work into small resumable steps. Mark requiresApproval true for risky or irreversible operations.",
      `Original task: ${task.prompt}`,
      `Last saved checkpoint: ${JSON.stringify(task.checkpoint || {})}`,
    ].join("\n\n"));
    const plan = parseCodingPlan(result.response.text());
    return store.update(task.id, { status: "paused", plan, summary: plan.summary, lastError: undefined, retryAt: undefined });
  } catch (error) {
    const delay = retryDelayMs(error, attempts);
    const detail = error instanceof Error ? error.message : "Provider request failed";
    const retryAt = delay === undefined ? undefined : new Date(Date.now() + delay).toISOString();
    return store.update(task.id, {
      status: "paused",
      lastError: detail.slice(0, 2000),
      retryAt,
    });
  }
}
