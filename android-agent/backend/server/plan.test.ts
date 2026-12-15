import assert from "node:assert/strict";
import test from "node:test";
import { parseCodingPlan } from "./plan.js";

test("parses a valid structured plan", () => {
  const plan = parseCodingPlan(JSON.stringify({
    summary: "Add a small feature",
    steps: [{
      id: "step-1",
      title: "Inspect",
      description: "Inspect the current implementation",
      expectedFiles: ["src/index.ts"],
      validation: ["npm test"],
    }],
    risks: ["Potential compatibility change"],
    requiresApproval: true,
  }));
  assert.equal(plan.summary, "Add a small feature");
  assert.equal(plan.steps.length, 1);
  assert.equal(plan.requiresApproval, true);
});

test("accepts fenced JSON responses", () => {
  const plan = parseCodingPlan(' ```json\n{"summary":"Plan","steps":[],"risks":[]}\n``` ');
  assert.equal(plan.summary, "Plan");
  assert.equal(plan.requiresApproval, true);
});

test("rejects malformed plan steps", () => {
  assert.throws(() => parseCodingPlan(JSON.stringify({
    summary: "Bad plan",
    steps: [{ id: "x", title: "x", description: "x", expectedFiles: [1], validation: [] }],
    risks: [],
  })), /malformed plan step/);
});

test("rejects plans that exceed step limits", () => {
  assert.throws(() => parseCodingPlan(JSON.stringify({
    summary: "Too many steps",
    steps: Array.from({ length: 31 }, (_, index) => ({
      id: String(index), title: "Step", description: "Description", expectedFiles: [], validation: [],
    })),
    risks: [],
  })), /safety limits/);
});

test("rejects arrays and invalid JSON", () => {
  assert.throws(() => parseCodingPlan("[]"), /invalid plan/);
  assert.throws(() => parseCodingPlan("{broken"), SyntaxError);
});
