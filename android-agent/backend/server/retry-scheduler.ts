import type { TaskStorePort } from "./task-store.js";
import { generateTaskPlan } from "./planner.js";

export function startRetryScheduler(store: TaskStorePort): () => void {
  let running = false;
  const tick = async () => {
    if (running || !process.env.GEMINI_API_KEY) return;
    running = true;
    try {
      const now = Date.now();
      const dueTasks = (await store.list()).filter((task) =>
        task.status === "paused" && task.retryAt && Date.parse(task.retryAt) <= now
      ).slice(0, 2);
      for (const task of dueTasks) {
        // Recheck before running to avoid retrying a task the user cancelled or resumed.
        const latest = await store.get(task.id);
        if (!latest || latest.status !== "paused" || !latest.retryAt || Date.parse(latest.retryAt) > Date.now()) continue;
        await generateTaskPlan(store, latest);
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.error("Quota retry scheduler tick failed:", message.slice(0, 500));
    } finally {
      running = false;
    }
  };
  const timer = setInterval(() => { void tick(); }, 15_000);
  timer.unref();
  void tick();
  return () => clearInterval(timer);
}
