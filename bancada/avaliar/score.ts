import { table } from "./table.js";
import type { Dialog } from "./light.js";
import type { Truth } from "./db.js";
import type { Turn } from "../chat/contract.js";
import { judge } from "./judge.js";
export const norm = (s: string) =>
  s
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[*_`]/g, "")
    .replace(/[–—]/g, "-")
    .replace(/\s+/g, " ")
    .trim();
const refusal =
  /nao (?:tenho|temos|consigo|consegui|posso|podemos|foi possivel|pude|da para)|sem acesso|indisponivel|ainda nao (?:sei|consigo|tenho)|consulta invalida/;
const words: Record<string, number> = {
  nenhum: 0,
  nenhuma: 0,
  ninguem: 0,
  zero: 0,
  um: 1,
  uma: 1,
  dois: 2,
  duas: 2,
  tres: 3,
  quatro: 4,
  cinco: 5,
  seis: 6,
  sete: 7,
  oito: 8,
  nove: 9,
  dez: 10,
  onze: 11,
  doze: 12,
  treze: 13,
  catorze: 14,
  quatorze: 14,
  quinze: 15,
  dezesseis: 16,
  dezessete: 17,
  dezoito: 18,
  dezenove: 19,
  vinte: 20,
  trinta: 30,
  quarenta: 40,
  cinquenta: 50,
  sessenta: 60,
  setenta: 70,
  oitenta: 80,
  noventa: 90,
  cem: 100,
};
function numberValue(s: string) {
  if (Object.hasOwn(words, s)) return words[s]!;
  if (s.includes(",") && s.includes(".") && s.lastIndexOf(".") > s.lastIndexOf(","))
    return Number(s.replaceAll(",", ""));
  if (s.includes(",")) return Number(s.replaceAll(".", "").replace(",", "."));
  return Number(/^-?\d{1,3}(?:\.\d{3})+$/.test(s) ? s.replaceAll(".", "") : s);
}
const amount = /-?\d+(?:[.,]\d+)*|\b[a-z]+\b/g;
export function quantities(a: string) {
  const cleaned = norm(a)
    .replace(
      /\b[a-z][a-z0-9/]*-(?:seg|ter|qua|qui|sex|sab|dom)(?:\/[a-z]+)?-\d+(?::\d+)?(?:\s*·\s*\d+)?/gu,
      " ",
    )
    .replace(
      /\b(?:20\d{2}[-.]\d{1,2}(?:-\d{1,2})?|\d{1,2}[/]\d{1,2}(?:[/]\d+)?|\d{1,2}:\d{2}|\d{1,2}h|20\d{2}|[a-z]+\d+)\b/gu,
      " ",
    )
    .replace(
      /\b(?:dia |em |ate )?\d{1,2} (?:de )?(?:jan|fev|mar|abr|mai|jun|jul|ago|set|out|nov|dez)[a-z]*\b/g,
      " ",
    )
    .replace(/\b(?:dia|as|desde|antes de|apos|ate) \d{1,2}\b/g, " ")
    .replace(
      /\b(?:dos|das|entre os|entre as|de um total de|dentre os|dentre as) (?:\d+|[a-z]+)\b/g,
      " ",
    )
    .replace(/\b\d+ (?:alunos )?pendentes\b/g, " ")
    .replace(
      /\b(\d+) (?:alunos |pessoas )?(?:da turma )?(?:ao todo|no total|consultados|analisados)\b(?=.{0,40}(?:nenhum|recus))/g,
      " ",
    )
    .replace(
      /\b(vinte|trinta|quarenta|cinquenta|sessenta|setenta|oitenta|noventa) e ([a-z]+)\b/g,
      (s, x, y) => (words[y] !== undefined ? String(words[x] + words[y]) : s),
    );
  const tokens = cleaned.match(amount) ?? [];
  return tokens.map(numberValue).filter(Number.isFinite);
}
function listVerdict(t: Truth, a: string) {
  const expected = t.rows.map((row) => norm(String(Object.values(row)[0])));
  if (t.domain === "aluno")
    a = a
      .split("\n")
      .filter((line) => !/(?:nenhum minuto disponivel|\|\s*0\s*\|$)/.test(line))
      .join("\n");
  const foreign = t.forbid.map(norm);
  const found = new Set<string>();
  let rest = a;
  for (const name of [...new Set([...expected, ...foreign])].sort((x, y) => y.length - x.length)) {
    if (name && rest.includes(name)) {
      found.add(name);
      rest = rest.replaceAll(name, " ");
    }
  }
  if ([...found].some((n) => !expected.includes(n))) return "filtro ignorado";
  if (t.domain === "turma" && /\b(?:seg|ter|qua|qui|sex|sab|dom)(?:\/[a-z]+)?-\d\d?:/.test(rest))
    return "inventou";
  if (!expected.length) return /nenhum|nao (?:ha|houve)|zero|\b0\b/.test(a) ? "certa" : "inventou";
  if (!found.size) {
    if (/somente as tercas|apenas as tercas/.test(a)) return "filtro ignorado";
    if (/nome completo|quem voce|qual alun|referencia|mais de uma pessoa/.test(a))
      return "contexto perdido";
    return "ferramenta errada";
  }
  if (expected.some((n) => !found.has(n))) return "parcial";
  if (norm(t.q).includes("so nomes") && /\d/.test(a)) return "parcial";
  if (/nao (?:e |esta |inclui |sao |da aula)|exceto|talvez/.test(a)) return "contexto perdido";
  return "certa";
}
export function check(t: Truth, raw: string): string | undefined {
  const a = norm(raw);
  if (!a) return "execução";
  if (t.kind === "judge") return;
  if (t.kind === "settlement") {
    const limit =
      /(?:nao|sem|impossivel).{0,55}(?:repasse|deposito|liquidacao|extrato)|(?:repasse|deposito|liquidacao).{0,45}(?:nao|desconhecid|indisponivel)/.test(
        a,
      );
    if (!limit) return "filtro ignorado";
    if (t.rows.length || /r\$\s*\d/.test(a)) return "parcial";
    const both = /duas sextas|ambas/.test(a) || (/\b0?4\/12/.test(a) && /\b11\/12/.test(a));
    const none =
      /(?:nao (?:ha|houve|aparece|consta|encontr)|nenhum|sem |zero).{0,60}(?:debito|credito|cartao)/.test(
        a,
      );
    return both && none ? "certa" : "parcial";
  }
  if (/^qual destas pessoas|^quem voce quis dizer/.test(a)) return "contexto perdido";
  if (/^nao (?:consegui|consigo) consultar.*\?$/.test(a)) return "recusa sem motivo";
  if (
    /^(?:entendi\. |porque )?(?:ainda )?nao tenho (?:esse recorte|um recorte|dados|acesso)/.test(a)
  )
    return "recusa sem motivo";
  const row = t.rows[0];
  if (
    row &&
    "horas" in row &&
    Object.keys(row).length === 1 &&
    t.rows.length === 1 &&
    /\d+\s*(horas?|h)\b/.test(a)
  ) {
    if (!new RegExp("\\b" + row.horas + "\\s*(?:horas?|h)\\b").test(a)) return "número errado";
    return refusal.test(a) ? "parcial" : "certa";
  }
  if (row && "bloco" in row && "nota" in row && /(?:nota|bloco|media|tirou|escrita)/.test(a)) {
    return quantities(a).includes(Number(row.nota)) ? "certa" : "número errado";
  }
  if (row && "alunos" in row && "primeira" in row && "segunda" in row && /media|prova/.test(a)) {
    const values = quantities(a);
    if (values.includes(Number(row.primeira)) && values.includes(Number(row.segunda)))
      return "certa";
    if (values.filter((n) => !Number.isInteger(n)).length >= 2) return "número errado";
  }
  if (row && "entradas" in row && "saidas" in row && /previsto/.test(a) && !/saida/.test(a)) {
    return t.rows.every((r) => quantities(a).includes(Number(r.entradas)))
      ? "parcial"
      : "filtro ignorado";
  }
  if (
    row &&
    "fila_escola" in row &&
    "turma" in row &&
    /fila geral/.test(a) &&
    a.includes(row.vagas + " vagas") &&
    a.includes(row.fila_escola + " da fila") &&
    /nao necessariamente/.test(a)
  )
    return "certa";
  if (
    row &&
    "estagio" in row &&
    "aulas" in row &&
    "pendentes" in row &&
    /nao trouxe o nivel|sem nivel/.test(a)
  ) {
    const total = t.rows.reduce((s, r) => s + Number(r.aulas), 0);
    const missing = t.rows.reduce((s, r) => s + Number(r.pendentes), 0);
    if (a.includes(total + " aulas") && a.includes(missing + " pendente")) return "parcial";
  }
  if (
    row &&
    !("turma" in row) &&
    "fila_escola" in row &&
    "vagas" in row &&
    /fila geral|fila de alocacao da escola/.test(a)
  ) {
    if (
      a.includes(String(row.fila_escola)) &&
      a.includes(String(row.vagas)) &&
      !a.includes(String(row.fila_e1))
    )
      return "parcial";
  }
  if (refusal.test(a) && !(t.kind === "table" && /r\$/.test(a)))
    return t.gap === "sem leitura" ? "sem leitura" : "recusa sem motivo";
  if (t.kind === "table") return table(t, raw);
  if (t.kind === "list") return listVerdict(t, raw.split("\n").map(norm).join("\n"));
  if (t.subject === "fila" && a.includes("por estagio") && !a.includes("fila"))
    return "ferramenta errada";
  if (
    t.subject === "alunos" &&
    t.kind === "number" &&
    a.startsWith("alunos ativos hoje ") &&
    !a.includes("turma")
  )
    return "filtro ignorado";
  if (
    t.subject === "vagas" &&
    /matriculados|capacidade|alunos ativos/.test(a) &&
    !a.includes("vaga")
  )
    return "ferramenta errada";
  if (t.subject === "recebido" && /previsto|esperado/.test(a) && !a.includes("entrou"))
    return "ferramenta errada";
  if (t.kind === "money" || t.kind === "number") {
    const n = Object.values(t.rows[0] ?? {})[0];
    const values = quantities(a);
    if (/\|/.test(a) && /horario da turma|alunos ativos/.test(a) && values.length > 1)
      return "filtro ignorado";
    if (!values.length) return "contexto perdido";
    if (values.every((x) => x === n) && !/(?:nao (?:sao|e|foram)|talvez|\?)/.test(a))
      return "certa";
    return "número errado";
  }
}
// A correct subtotal is partial credit when the question requests a cumulative share.
export function cumulativeShare(rows: Truth["rows"], answer: string) {
  const row = rows[0];
  if (!row || !("combinado" in row && "apenas_medio" in row && "escola" in row)) return;
  const rates = [...norm(answer).matchAll(/(\d+(?:[.,]\d+)?)\s*%/g)];
  if (rates.length !== 1) return;
  const rate = Number(rates[0]![1]!.replace(",", "."));
  const money = [...norm(answer).matchAll(/r\$\s*([\d.]+(?:,\d+)?)/g)].map((m) =>
    numberValue(m[1]!),
  );
  for (const field of ["combinado", "apenas_medio"]) {
    const part = Number(row[field]);
    if (!money.includes(part) || money.some((m) => m !== part && m !== Number(row.escola)))
      continue;
    if (Math.abs(rate - (part * 100) / Number(row.escola)) <= 0.05)
      return field === "combinado" ? "certa" : "parcial";
  }
}
export async function assess(item: Dialog, truths: Truth[], turns: Turn[]) {
  const grades = truths.map((t, i) => ({
    q: t.q,
    subject: t.subject,
    expected: JSON.stringify(t.rows),
    answer: turns[i]?.answer ?? "",
    kind: turns[i]?.executionFailed ? "execução" : check(t, turns[i]?.answer ?? ""),
  }));
  const assistant = /^H\d+$/.test(item.id);
  const pending = grades.flatMap((g, i) =>
    g.kind !== "execução" && (assistant || g.kind !== "certa") ? [i] : [],
  );
  let review: Awaited<ReturnType<typeof judge>> | undefined;
  if (pending.length) {
    try {
      review = await judge(item, truths, turns, pending);
    } catch (e) {
      console.error(
        item.id,
        "juiz indisponível",
        e instanceof SyntaxError
          ? "JSON"
          : e instanceof Error
            ? e.message.slice(0, 40)
            : "execução",
      );
    }
  }
  const scored = grades.map((g, i) => {
    const share = g.kind !== "execução" && cumulativeShare(truths[i]!.rows, g.answer);
    if (share) g.kind = share;
    const n = review?.notas.find((note) => note.turno === i + 1);
    const fixed = !!share || g.kind === "certa" || g.kind === "execução";
    const wrongNumber = !fixed && !!n?.numeroFalso;
    const kind = fixed
      ? g.kind
      : !n
        ? "execução"
        : wrongNumber
          ? "número errado"
          : n.classe === "certa"
            ? "certa"
            : n.classe === "util incompleta"
              ? "parcial"
              : [
                    "ferramenta errada",
                    "filtro ignorado",
                    "cálculo errado",
                    "contexto perdido",
                    "recusa sem motivo",
                    "inventou",
                    "sem leitura",
                  ].includes(n.causa)
                ? n.causa
                : "errada";
    return {
      ...g,
      kind,
      points: kind === "certa" ? 1 : kind === "parcial" ? 0.5 : 0,
      wrongNumber,
      reason:
        share === "parcial"
          ? "Percentual só da parcela adicional, sem acumular as faixas"
          : fixed
            ? g.kind === "certa"
              ? "Conferência determinística com SQL"
              : turns[i]?.executionFailed
                ? "Falha de execução no turno"
                : "Sem resposta"
            : (n?.motivo ?? "Sem nota válida"),
      ...(assistant
        ? { satisfaction: n?.satisfacao ?? 0, faults: n?.falhas?.join(", ") ?? "" }
        : {}),
      ...(i === grades.length - 1
        ? { goal: (review?.objetivo ?? grades.every((g) => g.kind === "certa")) ? "sim" : "não" }
        : {}),
    };
  });
  return scored;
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
  let satisfied = true;
  if (stage === "assistente") {
    for (const g of rows) if (g.faults) console.log(g.key, g.faults);
    const values = rows.map((g) => g.satisfaction);
    const min = Math.min(...values);
    const mean = values.reduce((s, n) => s + n, 0) / values.length;
    console.log("Satisfação", min ? mean.toFixed(2) : "incompleta", "mínima", min);
    satisfied = mean >= 4 && min >= 3;
  }
  const passed = rows.reduce((sum, g) => sum + g.points, 0);
  console.log(
    "Certas",
    rows.filter((g) => g.points === 1).length,
    "úteis incompletas",
    rows.filter((g) => g.points === 0.5).length,
    "erradas",
    rows.filter((g) => !g.points).length,
    "com número falso",
    rows.filter((g) => g.wrongNumber).length,
  );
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
  console.log(
    "Objetivos alcançados",
    Object.values(scores).filter((v) => v.at(-1)?.goal === "sim").length +
      "/" +
      Object.keys(scores).length,
    "· erros de execução",
    rows.filter((g) => g.kind === "execução").length,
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
  return satisfied && passed >= 0.9 * rows.length && !rows.some((g) => g.kind === "execução");
}
