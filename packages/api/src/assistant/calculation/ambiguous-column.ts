import type { Row } from "../result.js";
import { joined } from "./lineage.js";

export class AmbiguousColumn extends Error {
  constructor(name: string, qualified: string) {
    super(
      `A coluna ${name} tem valores diferentes na junção. Use ${qualified} para a fonte à direita ou o mesmo prefixo com o id da outra fonte, por exemplo r1_${name}. Em SQL, use o nome da tabela.`,
    );
  }
}

// Joins preserve the left name and prefix a colliding right name with its result id.
// Check actual contributing rows, including when reopening a saved join.
export function rejectAmbiguous(
  requested: string[],
  { names, rows, chosen }: { names: string[]; rows: Row[]; chosen?: ReadonlySet<string> },
): void {
  if (!rows[0] || !joined(rows[0])) return;
  for (const qualified of names) {
    const name = /^r[1-9]\d*_([a-zA-Z_][a-zA-Z0-9_.]*)$/u.exec(qualified)?.[1];
    if (
      name &&
      !chosen?.has(name) &&
      requested.includes(name) &&
      rows.some((row) => row[name] !== row[qualified])
    )
      throw new AmbiguousColumn(name, qualified);
  }
}
