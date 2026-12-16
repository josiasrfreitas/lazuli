// Preserve character positions so slices can be taken from the original statement.
export function maskLiterals(sql: string): string {
  return sql.replaceAll(/'(?:''|[^'])*'/g, (literal) => " ".repeat(literal.length));
}
