import type { Answer, Grade, Question } from "./grader.js";

const cash = "Quanto entrou no caixa em novembro de 2026?";
const forecast = "Quanto estava previsto por mês no ano de 2026?";
const families = [
  [cash, "E quantos alunos ativos temos?", "new"],
  [forecast, "E isso é bom?", "text"],
  [forecast, "Resume pra mim.", "text"],
  [
    "Como está a saúde financeira da escola?",
    "Não temos dados de despesa registrados, né?",
    "expense",
  ],
  [cash, "Mostra de novo.", "repeat"],
  [cash, "E em outubro do mesmo ano?", "new"],
  [forecast, "Qual o maior?", "text"],
  [cash, "Separa por forma de pagamento.", "new"],
  [forecast, "Mostra outra vez em tabela.", "repeat"],
  [cash, "O que esse indicador inclui?", "text"],
  [forecast, "Quanto gastamos no mesmo período?", "expense"],
  ["Quantos alunos ativos temos?", "E a frequência de novembro de 2026?", "new"],
  ["Quanto entrou no caixa em outubro de 2026?", "E em novembro?", "carry"],
  [
    "Quantos alunos ativos há na escola? Sugira um detalhamento que você consiga mostrar.",
    "Sim, mostre o detalhamento que sugeriu.",
    "suggestion",
  ],
  [forecast, "Por que houve essa diferença?", "text"],
  ["Faz uma projeção de receita no tempo, por favor.", "O que isso representa?", "forecast"],
] as const;

export const conversations: Question[] = families.map(([first, text], index) => {
  const id = "conversation-" + String(index + 1);
  return {
    id,
    family: id,
    first,
    text,
    split: "dev",
    category: "conversation",
    behavior: "answer",
    facts: [],
    accepted: [],
    forms: [],
    rows: [],
  };
});

function unsupported(answer: Answer, rows: Answer["rows"]): boolean {
  const values = rows.flatMap((row) =>
    Object.values(row).filter((value) => typeof value === "number"),
  );
  const prose = answer.text.replaceAll(/\b\d{4}-\d{2}(?:-\d{2})?\b/gu, "");
  return [...prose.matchAll(/\d[\d.]*(?:,\d+)?(?: mil\b|%)?/gu)].some(([token]) => {
    const amount = Number.parseFloat(token.replaceAll(".", "").replace(",", "."));
    if (/^20\d\d$/u.test(token)) return false;
    const scale = token.endsWith("mil") ? 1000 : 1;
    const precision = token.split(",")[1]?.match(/^\d+/u)?.[0].length ?? 0;
    return !values.some((value) => Math.abs(value / scale - amount) <= 0.5 * 10 ** -precision);
  });
}

export function gradeConversation(scenario: Question, answers: Answer[]): Grade {
  const expected = families[conversations.indexOf(scenario)]![2];
  const causes = [];
  const [first, last] = answers;
  if (!first || first.form === "text" || !last) causes.push("missing turn or initial data");
  if (answers.some((answer) => !answer.text.trim())) causes.push("missing text");
  if (
    answers.some((answer, index) =>
      unsupported(
        answer,
        answers.slice(0, index + 1).flatMap((turn) => turn.rows),
      ),
    )
  )
    causes.push("unsupported number");
  causes.push(...followUp(expected, answers));
  return {
    grade: causes.length > 0 ? "wrong" : "correct",
    causes,
    request: null,
    result: null,
    presentation: null,
  };
}

function followUp(expected: string, [first, last]: Answer[]): string[] {
  const causes = [];
  if (!last || !first) return [];
  const visible = last.form !== "text";
  if (["text", "expense"].includes(expected) && visible) causes.push("repetition");
  if (["new", "repeat"].includes(expected) && !visible) causes.push("missing visual");
  if (expected === "new" && JSON.stringify(first.plan) === JSON.stringify(last.plan))
    causes.push("unchanged cut");
  return [...causes, ...continuation(expected, [first, last])];
}
function continuation(expected: string, [first, last]: [Answer, Answer]): string[] {
  const causes = [];
  if (expected === "carry" && lostIntent(last)) causes.push("lost intent");
  if (expected === "forecast") return projected(first) ? [] : ["missing forecast"];
  if (expected === "suggestion") causes.push(...suggestion(first, last));
  if (missingLimit(expected, last.text)) causes.push("missing limitation");
  return causes;
}

function projected(answer: Answer): boolean {
  return (
    !!answer.plan?.measures.includes("parcela.previsto") &&
    answer.plan.groupBy.includes("mes") &&
    /vencimento/iu.test(answer.text)
  );
}
function suggestion(first: Answer, last: Answer): string[] {
  if (!first.text.includes("?")) return ["missing suggestion"];
  return last.failed ||
    last.rejected ||
    last.rows.length === 0 ||
    !last.plan?.groupBy.length ||
    !last.plan.measures.some((measure) => first.plan?.measures.includes(measure))
    ? ["unanswered suggestion"]
    : [];
}
function missingLimit(expected: string, text: string): boolean {
  return (
    expected === "expense" &&
    (!/despes|gast/iu.test(text) || !/consult|acess|leitura|disponível|disponíveis/iu.test(text))
  );
}

function lostIntent(last: Answer): boolean {
  return (
    !last.plan?.measures.includes("pagamento.recebido") ||
    last.plan.period?.from !== "2026-11" ||
    last.plan.period.to !== "2026-11"
  );
}
