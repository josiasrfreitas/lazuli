/** Novo aluno workshop: the draft, its rules and the derived money. Everything here is fictitious. */

export const DIRECTIONS = ["a", "b", "c"] as const;
export type Direction = (typeof DIRECTIONS)[number];

export const STEPS = [
  "aluno",
  "endereco",
  "pedagogico",
  "contrato",
  "material",
  "conferir",
] as const;
export type Step = (typeof STEPS)[number];

/** One screen of a direction; a direction may gather two steps in a single screen. */
export type Screen = { id: string; label: string; steps: readonly Step[] };

export const SCREENS: Record<Direction, readonly Screen[]> = {
  a: [
    { id: "aluno", label: "Aluno", steps: ["aluno"] },
    { id: "endereco", label: "Endereço", steps: ["endereco"] },
    { id: "pedagogico", label: "Pedagógico", steps: ["pedagogico"] },
    { id: "contrato", label: "Contrato", steps: ["contrato"] },
    { id: "material", label: "Material", steps: ["material"] },
    { id: "conferir", label: "Conferir", steps: ["conferir"] },
  ],
  b: [
    { id: "aluno", label: "Aluno e endereço", steps: ["aluno", "endereco"] },
    { id: "pedagogico", label: "Pedagógico", steps: ["pedagogico"] },
    { id: "contrato", label: "Contrato", steps: ["contrato"] },
    { id: "material", label: "Material", steps: ["material"] },
    { id: "conferir", label: "Conferir", steps: ["conferir"] },
  ],
  c: [
    { id: "aluno", label: "Aluno e endereço", steps: ["aluno", "endereco"] },
    { id: "pedagogico", label: "Pedagógico", steps: ["pedagogico"] },
    { id: "contrato", label: "Contrato e material", steps: ["contrato", "material"] },
    { id: "conferir", label: "Conferir", steps: ["conferir"] },
  ],
};

export type Person = {
  name: string;
  birth: string;
  cpf: string;
  rg: string;
  phone: string;
  email: string;
};

export type Address = {
  street: string;
  number: string;
  complement: string;
  neighborhood: string;
  city: string;
  state: string;
  postalCode: string;
};

export type Installment = { due: string; cents: number; method: string };
export type Book = {
  id: string;
  stageId: string | null;
  priceCents: number;
  scholarshipPct: string;
  lines: Installment[];
};

export type DocumentId = "student" | "guardian" | "residence" | "photo";
export type DocumentState = { status: "missing" | "sending" | "sent"; file?: string };

export type Scholarship = "none" | "partial" | "full";
export type Draft = {
  student: Person;
  lead: string | null;
  guardian: Person;
  address: Address;
  stageId: string | null;
  placement: { date: string; time: string; teacher: string } | null;
  entry: "CURRENT" | "NEXT";
  scheduleType: "REGULAR" | "PERSONALIZED" | "VIP";
  format: "IN_PERSON" | "ONLINE";
  teacher: string | null;
  classId: string;
  payerMode: "student" | "guardian" | "other";
  payer: Person;
  term: { start: string; end: string; agreed: string; firstDue: string };
  tuition: {
    cents: number | null;
    count: string;
    onTimePct: string;
    scholarship: Scholarship;
    pct: string;
    agreement: string;
  };
  books: Book[];
  documents: Record<DocumentId, DocumentState>;
};

const FULL = 100;
const MONTHS_IN_YEAR = 12;
const ADULT_AGE = 18;
const TODAY = { day: 15, month: 12, year: 2026 };

type DateParts = { day: number; month: number; year: number };

function parts(date: string): DateParts | null {
  const match = /^(\d{2})\/(\d{2})\/(\d{4})$/u.exec(date);
  return match ? { day: Number(match[1]), month: Number(match[2]), year: Number(match[3]) } : null;
}

const pad = (value: number): string => String(value).padStart(2, "0");

/** Adds calendar months to a dd/mm/aaaa date, clamping to the last day of the month. */
export function addMonths(date: string, months: number): string {
  const base = parts(date);
  if (!base) return date;
  const index = base.year * MONTHS_IN_YEAR + (base.month - 1) + months;
  const year = Math.floor(index / MONTHS_IN_YEAR);
  const month = (index % MONTHS_IN_YEAR) + 1;
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return `${pad(Math.min(base.day, last))}/${pad(month)}/${year}`;
}

/** Sortable month index of a date, used by the charges calendar. */
export function monthIndex(date: string): number {
  const value = parts(date);
  return value ? value.year * MONTHS_IN_YEAR + value.month - 1 : 0;
}

const MONTH_NAMES = [
  "jan",
  "fev",
  "mar",
  "abr",
  "mai",
  "jun",
  "jul",
  "ago",
  "set",
  "out",
  "nov",
  "dez",
];

export function monthName(index: number): { month: string; year: number } {
  return {
    month: MONTH_NAMES[index % MONTHS_IN_YEAR] ?? "",
    year: Math.floor(index / MONTHS_IN_YEAR),
  };
}

export function ageOf(birth: string): number | null {
  const value = parts(birth);
  if (!value) return null;
  const before =
    TODAY.month < value.month || (TODAY.month === value.month && TODAY.day < value.day);
  return TODAY.year - value.year - (before ? 1 : 0);
}

export function isMinor(draft: Draft): boolean {
  const age = ageOf(draft.student.birth);
  return age !== null && age < ADULT_AGE;
}

export function money(cents: number): string {
  return (cents / FULL).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

export function payerOf(draft: Draft): Person {
  if (draft.payerMode === "student") return draft.student;
  return draft.payerMode === "guardian" ? draft.guardian : draft.payer;
}

export function termMonths(draft: Draft): number {
  return Math.max(0, monthIndex(draft.term.end) - monthIndex(draft.term.start));
}

export type TuitionPlan = { count: number; cents: number; onTimeCents: number | null };

export function tuitionPlan({ tuition }: Draft): TuitionPlan {
  const base = tuition.cents ?? 0;
  if (tuition.scholarship === "full") return { count: 0, cents: 0, onTimeCents: null };
  const count = Number(tuition.count) || 0;
  if (tuition.scholarship === "partial")
    return {
      count,
      cents: Math.round(base * (1 - (Number(tuition.pct) || 0) / FULL)),
      onTimeCents: null,
    };
  const discount = Number(tuition.onTimePct) || 0;
  return {
    count,
    cents: base,
    onTimeCents: discount > 0 ? Math.round(base * (1 - discount / FULL)) : null,
  };
}

export function bookTotal(book: Book): number {
  return Math.round(book.priceCents * (1 - (Number(book.scholarshipPct) || 0) / FULL));
}

/** Splits the book's amount in monthly installments; the first ones absorb the odd cents. */
export function splitBook(book: Book, count: number, firstDue: string): Installment[] {
  const total = bookTotal(book);
  const each = Math.floor(total / count);
  const rest = total - each * count;
  return Array.from({ length: count }, (_line, index) => ({
    due: book.lines[index]?.due ?? addMonths(book.lines[0]?.due ?? firstDue, index),
    cents: each + (index < rest ? 1 : 0),
    method: book.lines[index]?.method ?? "later",
  }));
}

export type Totals = {
  tuition: number;
  books: number;
  total: number;
  onTimeTotal: number | null;
};

export function totals(draft: Draft): Totals {
  const plan = tuitionPlan(draft);
  const tuition = plan.count * plan.cents;
  const books = draft.books.reduce((sum, book) => sum + bookTotal(book), 0);
  return {
    tuition,
    books,
    total: tuition + books,
    onTimeTotal: plan.onTimeCents === null ? null : plan.count * plan.onTimeCents + books,
  };
}

export type MonthCharge = { index: number; tuition: number; books: number };

/** What falls due in each month, from the first charge to the last one. */
export function monthlyCharges(draft: Draft): MonthCharge[] {
  const plan = tuitionPlan(draft);
  const months = new Map<number, MonthCharge>();
  const add = (index: number, kind: "tuition" | "books", cents: number): void => {
    const current = months.get(index) ?? { index, tuition: 0, books: 0 };
    months.set(index, { ...current, [kind]: current[kind] + cents });
  };
  const first = monthIndex(draft.term.firstDue);
  for (let offset = 0; offset < plan.count; offset += 1) add(first + offset, "tuition", plan.cents);
  for (const book of draft.books)
    for (const line of book.lines) add(monthIndex(line.due), "books", line.cents);
  return [...months.values()].toSorted((left, right) => left.index - right.index);
}

export type Issue = { step: Step; field: string; message: string };

function personIssues(draft: Draft): Issue[] {
  const issues: Issue[] = [];
  const need = (field: string, value: string, message: string): void => {
    if (!value.trim()) issues.push({ step: "aluno", field, message });
  };
  need("student.name", draft.student.name, "Informe o nome do aluno.");
  if (!parts(draft.student.birth)) need("student.birth", "", "Informe a data como dd/mm/aaaa.");
  if (isMinor(draft)) {
    need("guardian.name", draft.guardian.name, "Aluno menor de idade precisa de responsável.");
    need("guardian.cpf", draft.guardian.cpf, "Informe o CPF do responsável.");
    need("guardian.phone", draft.guardian.phone, "Informe um telefone para contato.");
  }
  return issues;
}

function payerIssues(draft: Draft): Issue[] {
  const payer = payerOf(draft);
  const issues: Issue[] = [];
  if (!payer.name.trim())
    issues.push({ step: "contrato", field: "payer.name", message: "Informe quem paga." });
  if (!payer.cpf)
    issues.push({ step: "contrato", field: "payer.cpf", message: "Informe o CPF do pagador." });
  if (!payer.rg)
    issues.push({ step: "contrato", field: "payer.rg", message: "Informe o RG do pagador." });
  if (!payer.phone && !payer.email)
    issues.push({
      step: "contrato",
      field: "payer.phone",
      message: "Informe telefone ou e-mail.",
    });
  return issues;
}

function tuitionIssues({ tuition }: Draft): Issue[] {
  const issues: Issue[] = [];
  if (!tuition.cents)
    issues.push({
      step: "contrato",
      field: "tuition.cents",
      message: "Informe o valor da mensalidade.",
    });
  const pct = Number(tuition.pct);
  if (tuition.scholarship === "partial" && !(pct > 0 && pct < FULL))
    issues.push({
      step: "contrato",
      field: "tuition.pct",
      message: "Bolsa de 1 a 99%.",
    });
  if (tuition.scholarship !== "none" && !tuition.agreement.trim())
    issues.push({
      step: "contrato",
      field: "tuition.agreement",
      message: "Descreva o acordo da bolsa.",
    });
  return issues;
}

function bookIssues(draft: Draft): Issue[] {
  return draft.books.flatMap((book): Issue[] => {
    if (!book.stageId)
      return [{ step: "material", field: `book.${book.id}`, message: "Escolha o livro." }];
    const gap = bookTotal(book) - book.lines.reduce((sum, line) => sum + line.cents, 0);
    if (gap === 0) return [];
    const verb = gap > 0 ? "Faltam" : "Sobram";
    return [
      {
        step: "material",
        field: `lines.${book.id}`,
        message: `${verb} ${money(Math.abs(gap))} para fechar o valor do livro.`,
      },
    ];
  });
}

export function issuesOf(draft: Draft): Issue[] {
  return [
    ...personIssues(draft),
    ...payerIssues(draft),
    ...tuitionIssues(draft),
    ...bookIssues(draft),
  ];
}

export type Pending = { id: string; label: string; detail: string };

/** What can wait: none of these stops the enrollment. */
export function pendingLater(draft: Draft): Pending[] {
  const items: Pending[] = [];
  if (!draft.placement && !draft.classId)
    items.push({
      id: "class",
      label: "Turma ainda não escolhida",
      detail: "Pode ser definida depois, na ficha do aluno.",
    });
  if (!draft.address.street)
    items.push({
      id: "address",
      label: "Endereço em branco",
      detail: "Sai no contrato quando for preenchido.",
    });
  return items;
}

export function requiredDocuments(draft: Draft): DocumentId[] {
  return isMinor(draft)
    ? ["student", "guardian", "residence", "photo"]
    : ["student", "residence", "photo"];
}

export function missingDocuments(draft: Draft): DocumentId[] {
  return requiredDocuments(draft).filter((id) => draft.documents[id].status !== "sent");
}
