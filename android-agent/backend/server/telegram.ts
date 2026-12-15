import { randomUUID } from "node:crypto";
import { generateTaskPlan } from "./planner.js";
import type { CodingTask, TaskStorePort } from "./task-store.js";

interface TelegramUpdate {
  message?: {
    text?: string;
    chat?: { id?: number };
    from?: { id?: number };
  };
}

async function sendTelegramMessage(chatId: number, text: string): Promise<void> {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token) throw new Error("Telegram bot is not configured");
  const response = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ chat_id: chatId, text: text.slice(0, 4000), disable_web_page_preview: true }),
  });
  if (!response.ok) throw new Error(`Telegram sendMessage failed with HTTP ${response.status}`);
}

export async function handleTelegramUpdate(update: TelegramUpdate, store: TaskStorePort): Promise<void> {
  const message = update.message;
  const chatId = message?.chat?.id;
  const userId = message?.from?.id;
  const text = message?.text?.trim();
  if (!chatId || !userId || !text) return;

  if (text === "/myid") {
    await sendTelegramMessage(chatId, "Your Telegram user ID: " + userId + "\nAdd this number to TELEGRAM_ALLOWED_USER_IDS in your backend host settings.");
    return;
  }

  const allowed = (process.env.TELEGRAM_ALLOWED_USER_IDS || "")
    .split(",").map((value) => value.trim()).filter(Boolean);
  if (!allowed.includes(String(userId))) {
    await sendTelegramMessage(chatId, "Access denied. Ask the bot owner to allowlist your Telegram user ID.");
    return;
  }

  if (text === "/start" || text === "/help") {
    await sendTelegramMessage(chatId,
      "AI Coding Agent commands:\n/tasks — recent saved tasks\n/status TASK_ID — task status\n/cancel TASK_ID — cancel a task\nSend a normal message to create a software task and generate a plan. Code editing is not enabled yet.");
    return;
  }

  if (text === "/tasks") {
    const tasks = (await store.list()).slice(0, 8);
    await sendTelegramMessage(chatId, tasks.length
      ? tasks.map((task) => `${task.id} — ${task.status} — ${task.prompt.slice(0, 90)}`).join("\n")
      : "No saved tasks yet.");
    return;
  }

  const statusMatch = text.match(/^\/status\s+([a-f0-9-]{12,})$/i);
  if (statusMatch) {
    const task = await store.get(statusMatch[1]);
    await sendTelegramMessage(chatId, task
      ? `Status: ${task.status}\nAttempts: ${task.attempts}\nRetry at: ${task.retryAt || "not scheduled"}\nSummary: ${task.summary || "not available"}\nError: ${task.lastError || "none"}`
      : "Task not found.");
    return;
  }

  const cancelMatch = text.match(/^\/cancel\s+([a-f0-9-]{12,})$/i);
  if (cancelMatch) {
    const task = await store.get(cancelMatch[1]);
    if (!task) {
      await sendTelegramMessage(chatId, "Task not found.");
      return;
    }
    if (task.status === "completed") {
      await sendTelegramMessage(chatId, "A completed task cannot be cancelled.");
      return;
    }
    await store.update(task.id, { status: "cancelled", retryAt: undefined });
    await sendTelegramMessage(chatId, `Cancelled task ${task.id}.`);
    return;
  }

  if (text.startsWith("/")) {
    await sendTelegramMessage(chatId, "Unknown command. Send /help for commands.");
    return;
  }

  if (text.length > 20000) {
    await sendTelegramMessage(chatId, "Task description is too long (maximum 20,000 characters).");
    return;
  }
  const now = new Date().toISOString();
  const task: CodingTask = {
    id: randomUUID(), prompt: text, status: "queued",
    createdAt: now, updatedAt: now, attempts: 0,
  };
  await store.create(task);
  await sendTelegramMessage(chatId, `Task saved: ${task.id}\nGenerating a plan now…`);
  let updated;
  try {
    updated = await generateTaskPlan(store, task);
  } catch (error) {
    const detail = error instanceof Error ? error.message : "Planning is not configured";
    await sendTelegramMessage(chatId, "Task saved, but planning could not start: " + detail.slice(0, 500) + "\nTask: " + task.id);
    return;
  }
  if (updated?.retryAt) {
    await sendTelegramMessage(chatId, `Gemini quota limit reached. Automatic plan retry is scheduled for ${updated.retryAt}.\nTask: ${task.id}`);
  } else if (updated?.lastError) {
    await sendTelegramMessage(chatId, `Task saved but planning failed: ${updated.lastError}\nTask: ${task.id}`);
  } else {
    await sendTelegramMessage(chatId, `Plan ready.\n${updated?.summary || "No summary returned."}\nTask: ${task.id}\nNote: repository code editing is not enabled yet.`);
  }
}
