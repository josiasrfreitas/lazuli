import type { AssistantCell as Cell, AssistantColumn as Column } from "@lazuli/api";

import { formatValue } from "../catalog-blocks/format";
import type { ColumnType } from "../catalog-blocks/spec";

/*
 * How a result's columns read on the screen. The engine names them in the school's own words, but
 * as keys (`dias_atraso`, `saldo_reais`); the person never sees a key, a unit suffix or a status
 * code. A name nobody listed still reads well: its words, with accents, in sentence case.
 */

export type Shown = { name: string; label: string; kind: ColumnType | "boolean" };

const WHOLE: ReadonlyMap<string, string> = new Map(
  Object.entries({
    com_vaga: "Tem vaga",
    data: "Data",
    dias_atraso: "Dias de atraso",
    dias_da_turma: "Dias",
    dia_semana: "Dia da semana",
    estorno: "Valor estornado",
    fila_desde: "Na fila desde",
    idade_dias: "Dias em aberto",
    liquido: "Valor líquido",
    material: "Valor do material",
    mensalidade: "Valor da mensalidade",
    minutos_agendados: "Minutos já marcados",
    minutos_livres: "Minutos a marcar",
    minutos_perdidos: "Minutos perdidos",
    minutos_por_realizar: "Minutos por realizar",
    na_fila: "Está na fila",
    ocupa_vaga: "Ocupa vaga",
    original: "Valor original",
    pago: "Valor pago",
    saldo: "Falta pagar",
  }),
);

const ACCENTS: ReadonlyMap<string, string> = new Map(
  Object.entries({
    beneficiarios: "beneficiários",
    competencia: "competência",
    confirmacao: "confirmação",
    correcao: "correção",
    estagio: "estágio",
    frequencia: "frequência",
    historico: "histórico",
    horario: "horário",
    horarios: "horários",
    inicio: "início",
    intervencao: "intervenção",
    liquido: "líquido",
    matricula: "matrícula",
    matriculas: "matrículas",
    media: "média",
    mes: "mês",
    metodo: "forma de pagamento",
    minimo: "mínimo",
    maximo: "máximo",
    nivel: "nível",
    numero: "número",
    ocorrencia: "ocorrência",
    ocupacao: "ocupação",
    pendencia: "pendência",
    periodo: "período",
    presencas: "presenças",
    quitacao: "quitação",
    rematricula: "rematrícula",
    reposicao: "reposição",
    reposicoes: "reposições",
    responsavel: "responsável",
    saida: "saída",
    situacao: "situação",
    substituicao: "substituição",
    titulo: "título",
    ultima: "última",
    ultimo: "último",
    usuario: "usuário",
  }),
);

/** Status and kind codes the lists carry as they are stored. */
const VALUES: ReadonlyMap<string, string> = new Map(
  Object.entries({
    ACTIVE: "Ativo",
    ARCHIVED: "Arquivado",
    INACTIVE: "Inativo",
    DROPPED: "Desistente",
    SUSPENDED: "Suspenso",
    COMPLETED: "Concluído",
    TRANSFERRED: "Transferido",
    INTAKE: "Em entrada",
    REGULAR: "Regular",
    PERSONALIZED: "Personalizado",
    IN_PERSON: "Presencial",
    ONLINE: "On-line",
    SCHEDULED: "Agendado",
    CANCELLED: "Cancelado",
    ATTENDED: "Realizado",
    NO_SHOW: "Não compareceu",
    APPLIED: "Efetivado",
    PRESENT: "Presente",
    ABSENT: "Ausente",
    TUITION: "Mensalidade",
    ENROLLMENT_FEE: "Taxa de matrícula",
    MATERIAL: "Material",
    OTHER: "Outro",
    PIX: "Pix",
    BOLETO: "Boleto",
    CASH: "Dinheiro",
    CREDIT: "Cartão de crédito",
    DEBIT: "Cartão de débito",
    BANK_TRANSFER: "Transferência",
    PAID: "Pago",
    PENDING: "Pendente",
    OVERDUE: "Em atraso",
    PARTIAL: "Pago em parte",
    MAKEUP: "Reposição",
    PPT_COMPLEMENT: "Complemento de PPT",
    REINFORCEMENT: "Reforço",
    ASSESSMENT: "Avaliação",
    OPEN: "Aberto",
    IN_PROGRESS: "Em andamento",
    FOLLOWING_UP: "Em acompanhamento",
    CONCLUDED: "Concluído",
    CLOSED: "Encerrado",
    ENTRY: "Entrada",
    RETURN: "Retorno",
    PAUSE: "Pausa",
    EXIT: "Saída",
    CORRECTION: "Correção",
  }),
);

/** What each list is about, for "Consultando …". */
const SUBJECTS: ReadonlyMap<string, string> = new Map(
  Object.entries({
    acompanhamentos: "acompanhamentos",
    acordos: "negociações",
    agendamentos: "atendimentos agendados",
    alunos: "alunos",
    aulas: "aulas",
    calendario: "calendário escolar",
    carga: "horas dos docentes",
    contratos: "contratos",
    destinos: "turmas para reposição",
    horarios: "grade de horários",
    interessados: "interessados",
    intervencoes: "intervenções",
    materiais: "materiais",
    matriculas: "matrículas",
    movimentos: "entradas e saídas de alunos",
    notas: "notas",
    ocorrencias: "ocorrências",
    pagamentos: "pagamentos",
    parcelas: "mensalidades e parcelas",
    pendencias: "pendências",
    presencas: "presenças",
    professores: "docentes",
    recebimentos: "recebimentos",
    rematriculas: "rematrículas",
    reposicoes: "reposições",
    turmas: "turmas",
    visitas: "visitas",
  }),
);

const MONEY = /_reais$/iu;
const CENTS = /_centavos$|Cents$/u;
const SUFFIX = /_reais$|_centavos$|Cents$/iu;
/** A join keeps the result's id in front of a repeated name (`r2_aluno`). */
const JOINED = /^r\d+_/u;
const LIST = /^lista_/u;
const MONTH = /^\d{4}-\d{2}$/u;
const CENTS_PER_REAL = 100;
const PERCENT = 100;
const ABSENT = "—";

/** The subject in the person's words; an unlisted source never shows its key. */
export function subjectOf(source: string): string {
  return SUBJECTS.get(source.replace(LIST, "")) ?? "os registros da escola";
}

export function columnLabel(name: string): string {
  const key = name.replace(JOINED, "").replace(SUFFIX, "");
  const whole = WHOLE.get(key);
  if (whole) return whole;
  const words = key
    .split("_")
    .filter((word) => word.length > 0)
    .map((word) => ACCENTS.get(word) ?? word)
    .join(" ");
  return words.charAt(0).toLocaleUpperCase("pt-BR") + words.slice(1);
}

const UNIT_KINDS: ReadonlyMap<string, "money" | "percent"> = new Map([
  ["reais", "money"],
  ["centavos", "money"],
  ["ratio", "percent"],
  ["percent", "percent"],
]);

function numberKind({ name, unit }: Column): "money" | "percent" | "number" {
  const known = unit ? UNIT_KINDS.get(unit) : undefined;
  if (known) return known;
  return MONEY.test(name) || CENTS.test(name) ? "money" : "number";
}

function kindOf(column: Column): Shown["kind"] {
  if (column.type === "number") return numberKind(column);
  if (column.type !== "text") return column.type;
  return column.unit === "month" || column.name === "mes" ? "date" : "category";
}

export function present(column: Column): Shown {
  return { name: column.name, label: columnLabel(column.name), kind: kindOf(column) };
}

/** Columns as headings; a label that repeats gains its order, so no two headings are the same. */
export function presentAll(columns: readonly Column[]): Shown[] {
  const seen = new Map<string, number>();
  return columns.map((column) => {
    const shown = present(column);
    const count = (seen.get(shown.label) ?? 0) + 1;
    seen.set(shown.label, count);
    return count === 1 ? shown : { ...shown, label: `${shown.label} (${String(count)})` };
  });
}

/** The number as the screen's unit counts it: cents become reais, a share becomes a percent. */
export function amount(value: Cell | undefined, column: Column): number | null {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  if (column.unit === "centavos" || CENTS.test(column.name)) return value / CENTS_PER_REAL;
  return column.unit === "ratio" ? value * PERCENT : value;
}

const money = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const decimal = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 2 });

/** A number in the shown unit, with cents: a total must match the table beside it. */
export function formatAmount({ value, type }: Parameters<typeof formatValue>[0]): string {
  if (typeof value === "number" && type === "money") return money.format(value);
  if (typeof value === "number" && type === "number") return decimal.format(value);
  return formatValue({ value, type });
}

function formatText(value: string, column: Column): string {
  if (value === "") return ABSENT;
  if (kindOf(column) === "date" || MONTH.test(value)) return formatValue({ value, type: "date" });
  return VALUES.get(value) ?? value;
}

export function formatCell(value: Cell | undefined, column: Column): string {
  if (value === null || value === undefined) return ABSENT;
  if (typeof value === "boolean") return value ? "Sim" : "Não";
  if (typeof value === "string") return formatText(value, column);
  return formatAmount({ value: amount(value, column), type: numberKind(column) });
}

export function isNumeric(column: Column): boolean {
  return column.type === "number";
}
