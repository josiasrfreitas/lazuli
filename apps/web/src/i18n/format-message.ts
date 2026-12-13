/** Interpolate in one pass so braces inside a name or other value stay literal. */
export function formatMessage(pattern: string, ...values: unknown[]): string {
  return pattern.replaceAll(/\{(\d+)\}/gu, (_, index: string) => String(values[Number(index)]));
}
