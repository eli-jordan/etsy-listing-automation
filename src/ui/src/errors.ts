/** What a failure says: an Error's own message, otherwise `fallback` (the value as text when none). */
export function errorMessage(error: unknown, fallback?: string): string {
  if (error instanceof Error) return error.message;
  return fallback ?? String(error);
}
