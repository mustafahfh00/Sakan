export function getErrorMessage(error: unknown, fallback: string): string {
  if (error && typeof error === 'object' && 'data' in error) {
    const data = (error as { data?: unknown }).data;
    if (data && typeof data === 'object' && 'error' in data) {
      const nested = (data as { error?: { message?: unknown } }).error;
      if (nested && typeof nested.message === 'string') return nested.message;
    }
  }
  if (error instanceof Error && /network|fetch|connect/i.test(error.message)) {
    return 'Could not connect to Sakan. Check that the API server is running and try again.';
  }
  return fallback;
}
