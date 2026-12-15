/** Disposable fixtures: nothing here reads or writes real records. */
export const DIRECTIONS = [
  {
    id: "d",
    title: "D · Contrato direto",
    note: "Sem submenu: Contrato é um botão do trilho, separado das abas.",
  },
  {
    id: "a",
    title: "A · Submenu",
    note: "Abre ao passar o mouse ou clicar. Lista curta, solta ao lado do trilho.",
  },
  {
    id: "b",
    title: "B · Segundo nível",
    note: "Só abre com clique. O trilho ganha uma segunda coluna, sem vão.",
  },
  {
    id: "c",
    title: "C · Painel com situação",
    note: "Só abre com clique. Responde o básico antes de abrir o diálogo.",
  },
] as const;
export type Direction = (typeof DIRECTIONS)[number]["id"];
export const DIRECTION_IDS = DIRECTIONS.map((item) => item.id);

export const PEDAGOGY_DIRECTIONS = [
  {
    id: "1",
    title: "1 · Painel",
    note: "Acompanhamento numa linha que abre; abaixo, os cards de analytics.",
  },
  {
    id: "2",
    title: "2 · Lado a lado",
    note: "Analytics à esquerda; acompanhamento numa coluna estreita à direita.",
  },
  {
    id: "3",
    title: "3 · Perguntas",
    note: "Uma sanfona por pergunta, com a resposta visível quando fechada.",
  },
] as const;
export type PedagogyDirection = (typeof PEDAGOGY_DIRECTIONS)[number]["id"];
export const PEDAGOGY_DIRECTION_IDS = PEDAGOGY_DIRECTIONS.map((item) => item.id);

export const SCENARIOS = [
  { id: "normal", label: "Em dia, livro em 3 parcelas" },
  { id: "inadimplente", label: "Inadimplente, muitas ocorrências" },
  { id: "varios", label: "Dois contratos" },
  { id: "recente", label: "Recém-matriculado" },
  { id: "sem-contrato", label: "Sem contrato" },
  { id: "carregando", label: "Carregando" },
  { id: "envio", label: "Enviando documento" },
  { id: "sem-permissao", label: "Sem permissão financeira" },
] as const;
export type Scenario = (typeof SCENARIOS)[number]["id"];
export const SCENARIO_IDS = SCENARIOS.map((item) => item.id);

export const SECTIONS = [
  "visao-geral",
  "cadastro",
  "pedagogico",
  "planejamento",
  "financeiro",
] as const;
export type Section = (typeof SECTIONS)[number];

export type Signer = "student" | "guardian" | "other";
export type Student = {
  fullName: string;
  shortName: string;
  minor: boolean;
  guardian: string | null;
  payer: string;
  /** Fields the contract needs and the record does not have yet. */
  missing: string[];
};
const ADULT: Student = {
  fullName: "Alice Correia Moura",
  shortName: "Alice Correia",
  minor: false,
  guardian: null,
  payer: "Alice Correia Moura",
  missing: [],
};
const MINOR: Student = {
  fullName: "Eduarda Moreira Almeida",
  shortName: "Eduarda Moreira",
  minor: true,
  guardian: "Patrícia Moreira",
  payer: "Patrícia Moreira",
  missing: ["CPF do responsável", "Endereço do responsável"],
};
export function studentFor(scenario: Scenario): Student {
  return scenario === "inadimplente" ? MINOR : ADULT;
}
/** A minor never signs; an adult signs when they pay. Anyone else who pays is "outra pessoa". */
export function suggestedSigner(student: Student): Signer {
  if (student.guardian && (student.minor || student.payer === student.guardian)) return "guardian";
  return student.payer === student.fullName ? "student" : "other";
}

export type Contract = {
  id: string;
  label: string;
  shortLabel: string;
  period: string;
  startsOn: string;
  due: string;
  payer: string;
  punctuality: string;
  items: { name: string; terms: string; amountCents: number }[];
};
const ANNUAL: Contract = {
  id: "contract-1",
  label: "Contrato anual",
  shortLabel: "Anual · out/2026",
  period: "Outubro de 2026 → Outubro de 2027",
  startsOn: "01/10/2026",
  due: "Todo dia 10",
  payer: ADULT.payer,
  punctuality: "10% de desconto nas mensalidades pagas até o vencimento",
  items: [
    { name: "Mensalidades", terms: "12 × R$ 220,00", amountCents: 264_000 },
    { name: "Connect 2", terms: "À vista", amountCents: 42_000 },
    { name: "Connect 3", terms: "3 × R$ 140,00", amountCents: 42_000 },
  ],
};
const SHORT: Contract = {
  id: "contract-2",
  label: "Contrato de 6 meses",
  shortLabel: "6 meses · nov/2026",
  period: "Novembro de 2026 → Maio de 2027",
  startsOn: "03/11/2026",
  due: "Todo dia 15",
  payer: "Helena Moura",
  punctuality: "Sem desconto de pontualidade",
  items: [{ name: "Mensalidades", terms: "6 × R$ 340,00", amountCents: 204_000 }],
};

export function contractsFor(scenario: Scenario): Contract[] {
  if (scenario === "sem-contrato") return [];
  const oneBook = ANNUAL.items.filter((item) => item.name !== "Connect 3");
  if (scenario === "inadimplente") return [{ ...ANNUAL, payer: MINOR.payer, items: oneBook }];
  if (scenario === "recente") return [{ ...ANNUAL, items: oneBook }];
  return scenario === "varios" ? [ANNUAL, SHORT] : [ANNUAL];
}
