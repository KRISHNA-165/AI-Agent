export async function retry<T>(
  fn: () => Promise<T>,
  options: { retries?: number; delayMs?: number; backoffFactor?: number } = {}
): Promise<{ result?: T; error?: any; attempts: number }> {
  const maxRetries = options.retries ?? 3;
  let delay = options.delayMs ?? 500;
  const factor = options.backoffFactor ?? 2;

  let attempt = 0;
  let lastError: any = null;

  while (attempt < maxRetries) {
    attempt++;
    try {
      const result = await fn();
      return { result, attempts: attempt };
    } catch (err) {
      lastError = err;
      if (attempt >= maxRetries) break;
      await new Promise(resolve => setTimeout(resolve, delay));
      delay *= factor;
    }
  }

  return { error: lastError, attempts: attempt };
}
