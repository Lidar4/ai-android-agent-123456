import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { TaskStore, type CodingTask } from "./task-store.js";

function task(id: string): CodingTask {
  const now = new Date().toISOString();
  return { id, prompt: `Task ${id}`, status: "queued", createdAt: now, updatedAt: now, attempts: 0 };
}

test("creates tasks and restores them from disk", async () => {
  const directory = await mkdtemp(join(tmpdir(), "agent-store-"));
  try {
    const file = join(directory, "tasks.json");
    const store = new TaskStore(file);
    await store.create(task("task-1"));
    const restored = await new TaskStore(file).get("task-1");
    assert.equal(restored?.prompt, "Task task-1");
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
    await store.create(task("task-2"));
    const updated = await store.update("task-2", {
      status: "paused",
      checkpoint: { nextStep: "run unit tests", completedSteps: ["inspect"] },
    });
    assert.equal(updated?.status, "paused");
    assert.equal(updated?.prompt, "Task task-2");
    assert.equal((await store.get("task-2"))?.checkpoint?.nextStep, "run unit tests");
    const disk = JSON.parse(await readFile(file, "utf8")) as CodingTask[];
    assert.equal(disk.length, 1);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("serializes concurrent creates without dropping tasks", async () => {
  const directory = await mkdtemp(join(tmpdir(), "agent-store-"));
  try {
    const file = join(directory, "tasks.json");
    const store = new TaskStore(file);
    await Promise.all(Array.from({ length: 20 }, (_, index) => store.create(task(`task-${index}`))));
    const all = await store.list();
    assert.equal(all.length, 20);
    assert.equal(new Set(all.map((item) => item.id)).size, 20);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("returns undefined when updating an unknown task", async () => {
  const directory = await mkdtemp(join(tmpdir(), "agent-store-"));
  try {
    const store = new TaskStore(join(directory, "tasks.json"));
    assert.equal(await store.update("missing", { status: "paused" }), undefined);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
