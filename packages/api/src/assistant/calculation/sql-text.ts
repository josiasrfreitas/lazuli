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
