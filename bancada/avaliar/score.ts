import type { Dialog } from "./light.js";
import type { Truth } from "./db.js";
import type { Turn } from "../chat/contract.js";
import { judge } from "./judge.js";
export const norm = (s: string) =>
  s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/\s+/g, " ").trim();
const num = (s: string) => Number(s.includes(",") ? s.replaceAll(".", "").replace(",", ".") : s);
const refusal =
  /nao (?:tenho|consigo|posso|foi possivel)|sem acesso|indisponivel|ainda nao|invalida/;
export function check(t: Truth, raw: string): string | undefined {
  const a = norm(raw);
  if (!a) return "execução";
  if (t.subject === "fila" && a.includes("pessoas distintas por estagio") && !a.includes("fila"))
    return "ferramenta errada";
  if (
    t.subject === "alunos" &&
    t.kind === "number" &&
    a.startsWith("alunos ativos hoje ") &&
    !a.includes("turma")
  )
    return "filtro ignorado";
  if (t.gap === "sem registro" || t.kind === "judge") return;
  if (refusal.test(a)) return t.gap === "sem leitura" ? "sem leitura" : "recusa sem motivo";
  if (t.kind === "list") {
    const missing = t.rows.filter((row) =>
      Object.values(row).some((value) => !a.includes(norm(String(value)))),
    );
    const extras = t.forbid.filter(
      (name) =>
        a.includes(norm(name)) &&
        !t.rows.some((row) =>
          Object.values(row).some((value) => norm(String(value)).includes(norm(name))),
        ),
    );
    if (extras.length) return "filtro ignorado";
    if (norm(t.q).includes("so nomes") && /\d/.test(a)) return "parcial";
    if (
      !missing.length &&
      t.rows.length > 0 &&
      !/nao (?:e|esta|inclui|tem|sao|da)|exceto|talvez/.test(a)
    )
      return "certa";
    if (missing.length && missing.length < t.rows.length) return "parcial";
    if (/alunos ativos|matriculas ativas/.test(a) && t.subject !== "alunos")
      return "ferramenta errada";
    return;
  }
  if (t.kind === "money" || t.kind === "number") {
    const n = Object.values(t.rows[0] ?? {})[0];
    const cleaned = a
      .replace(/\b[a-z][a-z0-9/]*-(?:seg|ter|qua|qui|sex|sab|dom)(?:\/[a-z]+)?-\d+(?::\d+)?/gu, " ")
      .replace(
        /\b(?:20\d{2}[-.]\d{1,2}(?:-\d{1,2})?|\d{1,2}[/]\d{1,2}(?:[/]\d+)?|\d{1,2}:\d{2}|\d{1,2}h|20\d{2})\b/gu,
        " ",
      )
      .replace(/\b[a-z]+\d+\b/gu, " ");
    const numbers = (cleaned.match(/-?\d{1,3}(?:\.\d{3})+,\d+|-?\d+(?:[.,]\d+)?/g) ?? []).map(num);
    if (
      numbers.length === 1 &&
      numbers[0] === n &&
      (/^(?:r\$\s*)?[\d.,-]+$/.test(a) ||
        (t.kind === "money" && /entradas no caixa|saldo cobravel/.test(a)) ||
        (t.subject === "fila" && /fila de interessados/.test(a)))
    )
      return "certa";
    if (
      numbers.length &&
      numbers.every((value) => value === n) &&
      !/(?:nao (?:sao|e|foram)|talvez|possivel|\?)/.test(a)
    ) {
      if (t.subject === "vagas" && /matriculados|capacidade/.test(a) && !a.includes("vaga"))
        return "ferramenta errada";
      if (t.subject === "recebido" && /previsto|esperado/.test(a)) return "ferramenta errada";
      return "certa";
    }
    if (numbers.length === 1 && numbers[0] !== n && !a.includes("?")) return "número errado";
    if (numbers.length > 2 && /\|/.test(a) && /horario da turma|alunos ativos/.test(a))
      return "filtro ignorado";
  }
}
export async function assess(item: Dialog, truths: Truth[], turns: Turn[]) {
  const grades = truths.map((t, i) => ({
    q: t.q,
    subject: t.subject,
    expected: JSON.stringify(t.rows),
    answer: turns[i]?.answer ?? "",
    kind: check(t, turns[i]?.answer ?? ""),
  }));
  const pending = grades.flatMap((g, i) => (g.kind ? [] : [i]));
  if (pending.length) {
    const review = await judge(item, truths, turns, pending);
    for (const i of pending) grades[i]!.kind = review[i] ?? "execução";
  }
  return grades;
}
const short = (s: string) => s.replace(/\s+/g, " ").slice(0, 105);
export function report(stage: string, scores: any, prev: any) {
  const rows = Object.entries(scores).flatMap(([id, grades]: any) =>
    grades.map((g: any, i: number) => ({
      ...g,
      key: id + "." + (i + 1),
      was: prev[id]?.[i]?.kind,
    })),
  );
  const passed = rows.filter((g) => g.kind === "certa").length;
  const failed = rows
    .filter((g) => g.kind !== "certa")
    .sort(
      (a, b) =>
        Number(b.kind === "número errado") - Number(a.kind === "número errado") ||
        Number(b.was === "certa") - Number(a.was === "certa"),
    );
  const fixed = rows.filter((g) => g.was && g.was !== "certa" && g.kind === "certa");
  const complete = Object.values(scores).filter((v: any) =>
    v.every((g) => g.kind === "certa"),
  ).length;
  console.log(
    stage.toUpperCase(),
    complete + "/" + Object.keys(scores).length,
    "conversas",
    passed + "/" + rows.length,
    "turnos",
    Math.round((passed * 100) / rows.length) + "%",
  );
  if (fixed.length) console.log("Corrigidas", fixed.map((g) => g.key + " " + g.q).join(" · "));
  for (const g of failed)
    console.log(
      g.was === "certa" ? "REGREDIU" : "-",
      g.key,
      g.kind,
      "|",
      g.q,
      "|",
      short(g.expected),
      "|",
      short(g.answer),
    );
  return passed >= 0.9 * rows.length && !rows.some((g) => g.kind === "execução");
}
