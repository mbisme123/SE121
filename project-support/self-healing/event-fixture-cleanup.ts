export function requireOkResponse(response: { ok(): boolean; status(): number }, operation: string): void {
  if (!response.ok()) throw new Error(`${operation} failed with HTTP ${response.status()}`);
}

export async function runWithCleanup(run: () => Promise<void>, cleanup: () => Promise<void>): Promise<void> {
  let primaryError: unknown;
  let primaryFailed = false;
  try { await run(); } catch (error) { primaryError = error; primaryFailed = true; }
  try { await cleanup(); } catch (cleanupError) {
    if (primaryFailed) throw new AggregateError([primaryError, cleanupError], 'Event test and cleanup both failed');
    throw cleanupError;
  }
  if (primaryFailed) throw primaryError;
}
