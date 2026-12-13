/** Interpolate in one pass so braces inside a name or other value stay literal. */
export function formatMessage(
  pattern: string,
  ...values: (string | number | boolean | null | undefined)[]
): string {
  return pattern.replaceAll(/\{(\d+)\}/gu, (token: string, index: string) =>
    Number(index) < values.length ? String(values[Number(index)]) : token,
  );
}
