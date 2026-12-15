import type { CodingPlan } from "./task-store.js";

export function parseCodingPlan(raw: string): CodingPlan {
  const cleaned = raw.trim().replace(/^\x60\x60\x60(?:json)?\s*/i, "").replace(/\s*\x60\x60\x60$/, "");
  const value: unknown = JSON.parse(cleaned);
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("Model returned an invalid plan");
  }
  const plan = value as Partial<CodingPlan>;
  if (typeof plan.summary !== "string" || !Array.isArray(plan.steps) || !Array.isArray(plan.risks)) {
    throw new Error("Model plan is missing required fields");
  }
  if (plan.steps.length > 30 || plan.risks.length > 20) {
    throw new Error("Model plan exceeds safety limits");
  }
  const steps = plan.steps.map((step) => {
    if (!step || typeof step.id !== "string" || typeof step.title !== "string" ||
        typeof step.description !== "string" || !Array.isArray(step.expectedFiles) ||
        !step.expectedFiles.every((item) => typeof item === "string") ||
        !Array.isArray(step.validation) ||
        !step.validation.every((item) => typeof item === "string")) {
      throw new Error("Model returned a malformed plan step");
    }
    return {
      id: step.id.slice(0, 80),
      title: step.title.slice(0, 200),
      description: step.description.slice(0, 2000),
      expectedFiles: step.expectedFiles.slice(0, 50).map((item) => item.slice(0, 300)),
      validation: step.validation.slice(0, 30).map((item) => item.slice(0, 500)),
    };
  });
  return {
    summary: plan.summary.slice(0, 4000),
    steps,
    risks: plan.risks.filter((item): item is string => typeof item === "string").slice(0, 20).map((item) => item.slice(0, 500)),
    requiresApproval: plan.requiresApproval !== false,
  };
}
