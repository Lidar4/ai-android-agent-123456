export function isQuotaOrRateLimitError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return /\\b429\\b|resource[_ ]exhausted|quota|rate.?limit|too many requests/i.test(message);
}

export function retryDelayMs(error: unknown, attempts: number): number | undefined {
  if (!isQuotaOrRateLimitError(error)) return undefined;
  const message = error instanceof Error ? error.message : String(error);
  const match = message.match(/retry(?:\\s+after|\\s+in|Delay["']?\\s*[:=])\\s*([0-9]+(?:\\.[0-9]+)?)\\s*(ms|milliseconds?|s|seconds?|m|minutes?)/i);
  if (match) {
    const amount = Number(match[1]);
    const unit = match[2].toLowerCase();
    const multiplier = unit.startsWith("ms") ? 1 : unit.startsWith("m") ? 60_000 : 1_000;
    return Math.min(6 * 60 * 60_000, Math.max(1_000, amount * multiplier));
  }
  // Provider gave no reset hint: bounded exponential backoff, not a claimed quota-reset time.
  return Math.min(6 * 60 * 60_000, 60_000 * (2 ** Math.min(Math.max(attempts - 1, 0), 8)));
}
