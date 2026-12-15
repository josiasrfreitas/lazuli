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
  return Array.from(answer.text.matchAll(/\d[\d.]*(?:,\d+)?(?: mil\b|%)?/gu)).some(([token]) => {
    const amount = Number.parseFloat(token.replaceAll(".", "").replace(",", "."));
    if (/^20\d\d$/u.test(token)) return false;
    const scale = token.endsWith("mil") ? 1000 : token.endsWith("%") ? 0.01 : 1;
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
  if (last) {
    const visible = last.form !== "text";
    if ((expected === "text" || expected === "expense") && visible) causes.push("repetition");
    if ((expected === "new" || expected === "repeat") && !visible) causes.push("missing visual");
    if (expected === "new" && JSON.stringify(first?.plan) === JSON.stringify(last.plan))
      causes.push("unchanged cut");
    if (expected === "expense" && !/despes|gast/iu.test(last.text))
      causes.push("missing limitation");
  }
  return {
    grade: causes.length ? "wrong" : "correct",
    causes,
    request: null,
    result: null,
    presentation: null,
  };
}
