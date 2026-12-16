import type { Row } from "./contract.js";

export function grupo(r: Row, negotiated: Set<string>) {
  if (negotiated.has(String(r.parcela))) return "acordo";
  return r.tipo === "TUITION" ? "normal" : "outra";
}
export function debtGroups(rows: Row[], dimensions: string[]) {
  const grouped = new Map<string, Row>();
  for (const row of rows) {
    const fields = Object.fromEntries(
      dimensions.map((k) => [k, k === "tipo_cobranca" ? row.tipo : row[k]]),
    );
    const key = JSON.stringify(fields);
    const item = grouped.get(key) ?? { ...fields, "parcela.saldo_reais": 0 };
    item["parcela.saldo_reais"] =
      (Math.round(Number(item["parcela.saldo_reais"]) * 100) +
        Math.round(Number(row.saldo_reais) * 100)) /
      100;
    grouped.set(key, item);
  }
  return [...grouped.values()];
}
