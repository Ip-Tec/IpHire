/** The text of a caught error, whatever was thrown. */
export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Current time in milliseconds, for use in event handlers. */
export const now = (): number => Date.now();
