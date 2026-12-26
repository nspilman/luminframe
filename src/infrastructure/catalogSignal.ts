// Node 22 supports AbortSignal.any. The project's older DOM typings omit it.
// Preserve the first abort reason so a recoverable timeout stays distinct from cancellation.
export function withDeadline(request: AbortSignal, deadline: AbortSignal): AbortSignal {
  const signals = AbortSignal as typeof AbortSignal & { any(signals: AbortSignal[]): AbortSignal }
  return signals.any([request, deadline])
}
