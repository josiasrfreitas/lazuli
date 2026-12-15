// The SDK can perform several HTTP requests in one turn. Debit before dispatch,
// then release unused credit only when every request has a matching usage report.
type Budget = {
  total: () => number;
  guard: (send: typeof fetch) => typeof fetch;
  settle: (actual: number | null, calls: number) => number;
};
export function spending({ cap, reserve }: { cap: number; reserve: number }): Budget {
  if (!Number.isFinite(cap) || !Number.isFinite(reserve) || cap <= 0 || reserve <= 0)
    throw new Error("Limites de custo inválidos");
  let settled = 0;
  let pending = 0;
  const total = (): number => settled + pending * reserve;
  return {
    total,
    guard: (send) => async (input, init) => {
      if (total() + reserve > cap) throw new Error("Orçamento esgotado");
      pending++;
      return send(input, init);
    },
    settle: (actual, calls) => {
      const reserved = pending * reserve;
      const known =
        calls === pending &&
        actual !== null &&
        Number.isFinite(actual) &&
        actual >= 0 &&
        actual <= reserved;
      const cost = known ? actual : reserved;
      settled += cost;
      pending = 0;
      return cost;
    },
  };
}
