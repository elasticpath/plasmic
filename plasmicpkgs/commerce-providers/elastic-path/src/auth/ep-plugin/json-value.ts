export function isRecord(value: unknown): value is Record<string, unknown> {
  return value != null && typeof value === "object" && !Array.isArray(value);
}

export function nonemptyString(value: unknown): value is string {
  return typeof value === "string" && value.length > 0;
}

export async function discard(response: Response): Promise<void> {
  await response.text().catch(() => "");
}
