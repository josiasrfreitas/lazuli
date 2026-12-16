import type { Truth } from "./db.js";
const normalize = (s: string) =>
  s.normalize("NFD").replace(/\p{M}/gu, "").replace(/[*_`]/g, "").toLowerCase();
const alias: Record<string, string> = {
  monday: "segunda|seg",
  tuesday: "terca|ter",
  wednesday: "quarta|qua",
  thursday: "quinta|qui",
  friday: "sexta|sex",
  saturday: "sabado|sab",
  sunday: "domingo|dom",
  cash: "dinheiro",
  recurring_credit: "credito recorrente|credito",
  debit: "debito",
  present: "presente|compareceu",
  absent: "ausente|faltou|falta",
  true: "sim|confirmada|abaixo",
  false: "nao|pendente|acima",
};
const months = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
function has(s: string, value: any) {
  if (value === null) return true;
  if (typeof value === "number") {
    const strings = s.match(/-?\d+(?:[,.]\d+)*/g) ?? [];
    return strings.some((word) => {
      const br = word.replaceAll(".", "").replace(",", ".");
      return (
        Number(word) === value ||
        ((word.includes(",") || /^\d{1,3}(\.\d{3})+$/.test(word)) && Number(br) === value)
      );
    });
  }
  const v = normalize(String(value));
  if (s.includes(v)) return true;
  if (/^20\d\d-\d\d/.test(v)) {
    const [year, m, d] = v.split("-");
    const month = months[Number(m) - 1];
    return d
      ? s.includes(d + "/" + m) || new RegExp("\\b0?" + Number(d) + " (de )?" + month).test(s)
      : s.includes(m + "/" + year) || s.includes(month);
  }
  if (/^\d\d:\d\d/.test(v))
    return (
      s.includes(v.slice(0, 5)) ||
      s.includes(v.slice(0, 2) + "h" + (v.slice(3, 5) === "00" ? "" : v.slice(3, 5)))
    );
  return alias[v]?.split("|").some((item) => s.includes(item)) ?? false;
}
// Keep related cells on the same logical line. A correct number in another
// group must not satisfy a missing row. Consume each matching row once.
export function table(t: Truth, raw: string) {
  const a = normalize(raw);
  if (!t.rows.length)
    return /nenhum|nao (?:ha|houve|tem|encontr|aparec|fic|existe)|zero|\b0\b|vazi[oa]|sem (?:aulas|alteracoes|registros)/.test(
      a,
    )
      ? "certa"
      : "inventou";
  const lines = a
    .split(/\n|;/)
    .map((s) => s.trim())
    .filter(Boolean);
  const one = t.rows.length === 1;
  let hits = 0,
    wrong = false;
  for (const row of t.rows) {
    const values = Object.values(row).filter((v) => v !== null);
    const key = values.filter((v) => typeof v === "string");
    const check = (s: string) => values.every((v) => has(s, v));
    const idx = lines.findIndex(check);
    if (idx >= 0 || (one && check(a))) {
      hits++;
      if (idx >= 0) lines.splice(idx, 1);
    } else if (
      key.length &&
      lines.some(
        (line) =>
          key.every((k) => has(line, k)) &&
          /\d/.test(line) &&
          values.some((v) => typeof v === "number" && !has(line, v)),
      )
    )
      wrong = true;
  }
  if (wrong) return "número errado";
  if (hits === t.rows.length) return "certa";
  if (hits) return "parcial";
  return /\d/.test(a) && one ? "número errado" : "ferramenta errada";
}
