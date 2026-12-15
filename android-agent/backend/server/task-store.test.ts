import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { TaskStore, type CodingTask } from "./task-store.js";

test("creates tasks and restores them from disk", async () => {
  const directory = await mkdtemp(join(tmpdir(), "agent-store-"));
  try {
    const file = join(directory, "tasks.json");
    const store = new TaskStore(file);
    const now = new Date().toISOString();
    const task: CodingTask = { id: "task-1", prompt: "Add a feature", status: "queued", createdAt: now, updatedAt: now, attempts: 0 };
    await store.create(task);
    const restored = await new TaskStore(file).get("task-1");
    assert.equal(restored?.prompt, "Add a feature");
    assert.equal(restored?.status, "queued");
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("saves a resumable checkpoint without losing the task prompt", async () => {
  const directory = await mkdtemp(join(tmpdir(), "agent-store-"));
  try {
    const file = join(directory, "tasks.json");
    const store = new TaskStore(file);
    const now = new Date().toISOString();
    await store.create({ id: "task-2", prompt: "Fix tests", status: "queued", createdAt: now, updatedAt: now, attempts: 0 });
    const updated = await store.update("task-2", { status: "paused", checkpoint: { nextStep: "run unit tests", completedSteps: ["inspect"] } });
    assert.equal(updated?.status, "paused");
    assert.equal(updated?.prompt, "Fix tests");
    assert.equal((await store.get("task-2"))?.checkpoint?.nextStep, "run unit tests");
    const disk = JSON.parse(await readFile(file, "utf8")) as CodingTask[];
    assert.equal(disk.length, 1);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
