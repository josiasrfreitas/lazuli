import type { Results } from "./contract.js";

// Audit only. Compare opaque identifiers before local display substitution.
// Rows with multiple entities of one role can represent several records, so skip them.
export function transcricao(text: string, results: Results) {
  const misses: number[] = [];
  let checked = 0;
  for (const [i, line] of text.split("\n").entries()) {
    if (!line.includes("|")) continue;
    const cells = line.split("|").map((s) => s.replaceAll("*", "").replaceAll("`", "").trim());
    const ids = [
      ...new Set(
        line.match(
          /\b(?:TURMA|ALUNO|PAGADOR|PROFESSOR|INTERESSADO|RESPONSAVEL|FORNECEDOR|COLABORADOR)_\d+\b/g,
        ) ?? [],
      ),
    ];
    if (!ids.length || new Set(ids.map((v) => v.split("_")[0])).size !== ids.length) continue;
    const start = cells
      .map((c) => /^(\d{1,2})(?:h(\d\d)?|:(\d\d))(?:\s*(?:–|-|às).*)?$/i.exec(c))
      .find(Boolean);
    const time = start
      ? start[1]!.padStart(2, "0") + ":" + (start[2] ?? start[3] ?? "00")
      : undefined;
    checked++;
    let matched = false;
    for (const result of results.values()) {
      if (
        result.rows.some((r) => {
          const values = Object.values(r);
          return (
            ids.every((id) => values.includes(id)) &&
            (!time || values.some((v) => typeof v === "string" && v.slice(0, 5) === time))
          );
        })
      ) {
        matched = true;
        break;
      }
    }
    if (!matched) misses.push(i + 1);
  }
  return { checked, misses };
}
