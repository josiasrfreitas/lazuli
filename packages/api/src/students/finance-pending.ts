/** Student pending kinds that select students by the state of their contracts or receivables. */
const FINANCE_PENDING_KINDS: ReadonlySet<string> = new Set(["renewals", "materials", "overdue"]);

/**
 * Whether a student filter asks for students by the state of their contracts or receivables,
 * which a profile without contracts-receivables may not do.
 */
export function selectsByFinance(pending: readonly string[] | undefined): boolean {
  return pending?.some((kind) => FINANCE_PENDING_KINDS.has(kind)) ?? false;
}
