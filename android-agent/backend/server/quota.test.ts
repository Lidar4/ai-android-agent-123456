import assert from "node:assert/strict";
import test from "node:test";
import { isQuotaOrRateLimitError, retryDelayMs } from "./quota.js";

test("detects quota and HTTP 429 errors", () => {
  assert.equal(isQuotaOrRateLimitError(new Error("429 Too Many Requests")), true);
  assert.equal(isQuotaOrRateLimitError(new Error("RESOURCE_EXHAUSTED")), true);
  assert.equal(isQuotaOrRateLimitError(new Error("invalid API key")), false);
});

test("uses provider retry hints when available", () => {
  assert.equal(retryDelayMs(new Error("Quota exceeded. Please retry in 12s"), 1), 12_000);
  assert.equal(retryDelayMs(new Error("429 retry after 2 minutes"), 1), 120_000);
});

test("uses bounded backoff when provider gives no reset hint", () => {
  assert.equal(retryDelayMs(new Error("429 rate limit"), 1), 60_000);
  assert.equal(retryDelayMs(new Error("429 rate limit"), 99), 6 * 60 * 60_000);
  assert.equal(retryDelayMs(new Error("network failure"), 1), undefined);
});
