// Preserve character positions so slices can be taken from the original statement.
export function maskLiterals(sql: string): string {
  return sql.replaceAll(/'(?:''|[^'])*'/g, (literal) => " ".repeat(literal.length));
}

// Keep offsets into the submitted SQL while hiding nested clauses.
export function surface(sql: string): string {
  const masked = maskLiterals(sql);
  let depth = 0;
  return masked.replaceAll(/./gsu, (token) => {
    if (token === ")") depth--;
    const visible = depth === 0;
    if (token === "(") depth++;
    return visible ? token : " ".repeat(token.length);
  });
}
export function selects(sql: string): string[] {
  const result = [sql];
  const masked = maskLiterals(sql);
  const starts: number[] = [];
  for (const match of masked.matchAll(/[()]/gu)) {
    if (match[0] === "(") starts.push(match.index + 1);
    else {
      const start = starts.pop();
      if (start !== undefined && /^\s*select\b/iu.test(masked.slice(start, match.index)))
        result.push(sql.slice(start, match.index));
    }
  }
  return result;
}

// Apply the aggregate's row predicate before counting contributors, for both
// installment provenance and multiplicity checks.
export function withFilter(sql: string, relation: string): string | undefined {
  const masked = maskLiterals(sql);
  if (!/\bfilter\s*\(/iu.test(masked)) return relation;
  const aggregates = masked.match(/\b(?:sum|avg|count|min|max|total)\s*\(/giu);
  const filter = /\bfilter\s*\(\s*where\b((?:[^()]|\([^()]*\))*)\)/iu.exec(masked);
  if (!filter || aggregates?.length !== 1) return;
  const start = filter.index + filter[0].length - filter[1]!.length - 1;
  const condition = sql.slice(start, start + filter[1]!.length);
  const where = maskLiterals(relation).search(/\bwhere\b/iu);
  if (where < 0) return relation + " WHERE (" + condition + ")";
  return (
    relation.slice(0, where) +
    " WHERE (" +
    relation.slice(where + "where".length) +
    ") AND (" +
    condition +
    ")"
  );
}
