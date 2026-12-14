import type { ResultColumn, Row } from "../blocks/spec";

/*
 * Fictional rows for the workshop, shaped like the existing trusted reads they stand for (the
 * codes are the inventory's: F = financeiro, C = comercial, G = pedagógico, I = Início). A school
 * of about 230 active students in 2026; no value comes from a real database.
 */

const MONTH = { name: "mes", label: "Mês", type: "date" } as const satisfies ResultColumn;

/** F6 · finance.analytics: billed by due month and received by payment month, in reais. */
export const cashflow = {
  columns: [
    MONTH,
    { name: "cobrado", label: "Cobrado", type: "money" },
    { name: "recebido", label: "Recebido", type: "money" },
    { name: "saldo", label: "Saldo em aberto", type: "money" },
  ] satisfies ResultColumn[],
  rows: [
    { mes: "2026-01", cobrado: 98_420, recebido: 95_180, saldo: 1240 },
    { mes: "2026-02", cobrado: 112_860, recebido: 104_330, saldo: 2310 },
    { mes: "2026-03", cobrado: 101_540, recebido: 99_870, saldo: 1120 },
    { mes: "2026-04", cobrado: 100_980, recebido: 97_450, saldo: 1960 },
    { mes: "2026-05", cobrado: 99_760, recebido: 98_020, saldo: 1480 },
    { mes: "2026-06", cobrado: 99_310, recebido: 94_610, saldo: 2870 },
    { mes: "2026-07", cobrado: 109_920, recebido: 101_240, saldo: 3390 },
    { mes: "2026-08", cobrado: 104_650, recebido: 102_880, saldo: 2050 },
    { mes: "2026-09", cobrado: 103_870, recebido: 99_310, saldo: 2940 },
    { mes: "2026-10", cobrado: 103_220, recebido: 98_740, saldo: 3610 },
    { mes: "2026-11", cobrado: 102_990, recebido: 95_920, saldo: 5430 },
    { mes: "2026-12", cobrado: 104_880, recebido: 61_230, saldo: 43_650 },
  ] satisfies Row[],
};

/** F5 · open balance by due month, from this month on. */
export const receivable = {
  columns: [
    MONTH,
    { name: "saldo", label: "Saldo a receber", type: "money" },
  ] satisfies ResultColumn[],
  rows: [
    { mes: "2026-12", saldo: 43_650 },
    { mes: "2027-01", saldo: 96_310 },
    { mes: "2027-02", saldo: 95_870 },
    { mes: "2027-03", saldo: 94_120 },
    { mes: "2027-04", saldo: 92_960 },
    { mes: "2027-05", saldo: 91_480 },
    { mes: "2027-06", saldo: 88_730 },
  ] satisfies Row[],
};

/** F3 and F10 · overdue balance today by age band, every year. */
export const overdue = {
  columns: [
    { name: "faixa", label: "Atraso", type: "category" },
    { name: "saldo", label: "Saldo vencido", type: "money" },
    { name: "contratos", label: "Contratos", type: "number" },
  ] satisfies ResultColumn[],
  rows: [
    { faixa: "1–15 dias", saldo: 6140, contratos: 9 },
    { faixa: "16–30 dias", saldo: 4310, contratos: 5 },
    { faixa: "31–60 dias", saldo: 3870, contratos: 4 },
    { faixa: "61–90 dias", saldo: 2200, contratos: 3 },
    { faixa: "Mais de 90 dias", saldo: 1900, contratos: 2 },
  ] satisfies Row[],
};

/** F4 · settled share of what fell due this year up to today. */
export const settlement = {
  columns: [
    MONTH,
    { name: "liquidacao", label: "Liquidação", type: "percent" },
  ] satisfies ResultColumn[],
  rows: [
    { mes: "2026-07", liquidacao: 94.8 },
    { mes: "2026-08", liquidacao: 94.4 },
    { mes: "2026-09", liquidacao: 93.9 },
    { mes: "2026-10", liquidacao: 93.6 },
    { mes: "2026-11", liquidacao: 93.3 },
    { mes: "2026-12", liquidacao: 93.1 },
  ] satisfies Row[],
};

/** I2 · active students by age band. */
export const ages = {
  columns: [
    { name: "faixa", label: "Faixa etária", type: "category" },
    { name: "alunos", label: "Alunos", type: "number" },
  ] satisfies ResultColumn[],
  rows: [
    { faixa: "Até 11 anos", alunos: 64 },
    { faixa: "12 a 17 anos", alunos: 108 },
    { faixa: "18 anos ou mais", alunos: 58 },
  ] satisfies Row[],
};

/** I3 · leads registered in the month and those linked to a student. */
export const monthConversion = {
  columns: [
    MONTH,
    { name: "leads", label: "Leads", type: "number" },
    { name: "vinculados", label: "Com aluno vinculado", type: "number" },
    { name: "taxa", label: "Conversão", type: "percent" },
  ] satisfies ResultColumn[],
  rows: [
    { mes: "2026-07", leads: 31, vinculados: 14, taxa: 45.2 },
    { mes: "2026-08", leads: 22, vinculados: 9, taxa: 40.9 },
    { mes: "2026-09", leads: 17, vinculados: 6, taxa: 35.3 },
    { mes: "2026-10", leads: 15, vinculados: 5, taxa: 33.3 },
    { mes: "2026-11", leads: 16, vinculados: 7, taxa: 43.8 },
    { mes: "2026-12", leads: 14, vinculados: 6, taxa: 42.9 },
  ] satisfies Row[],
};

/** C1 · conversion into enrolment by lead origin (registered this year). */
export const originConversion = {
  columns: [
    { name: "origem", label: "Origem", type: "category" },
    { name: "leads", label: "Leads", type: "number" },
    { name: "matriculas", label: "Matrículas", type: "number" },
    { name: "taxa", label: "Conversão", type: "percent" },
  ] satisfies ResultColumn[],
  rows: [
    { origem: "Indicação", leads: 48, matriculas: 24, taxa: 50 },
    { origem: "Instagram", leads: 71, matriculas: 19, taxa: 26.8 },
    { origem: "Google", leads: 32, matriculas: 11, taxa: 34.4 },
    { origem: "Passou na frente", leads: 19, matriculas: 7, taxa: 36.8 },
    { origem: "Evento", leads: 14, matriculas: 3, taxa: 21.4 },
  ] satisfies Row[],
};

/** C2 · class entries of leads of any intake, by month. */
export const enrolments = {
  columns: [
    MONTH,
    { name: "matriculas", label: "Matrículas", type: "number" },
  ] satisfies ResultColumn[],
  rows: [
    { mes: "2026-01", matriculas: 21 },
    { mes: "2026-02", matriculas: 34 },
    { mes: "2026-03", matriculas: 12 },
    { mes: "2026-04", matriculas: 6 },
    { mes: "2026-05", matriculas: 5 },
    { mes: "2026-06", matriculas: 4 },
    { mes: "2026-07", matriculas: 26 },
    { mes: "2026-08", matriculas: 18 },
    { mes: "2026-09", matriculas: 7 },
    { mes: "2026-10", matriculas: 5 },
    { mes: "2026-11", matriculas: 4 },
    { mes: "2026-12", matriculas: 2 },
  ] satisfies Row[],
};

/** C7 · contracts closed per month (revenue-totals). */
export const closings = {
  columns: [
    MONTH,
    { name: "contratos", label: "Contratos fechados", type: "number" },
    { name: "volume", label: "Volume contratado", type: "money" },
  ] satisfies ResultColumn[],
  rows: [
    { mes: "2026-07", contratos: 31, volume: 148_200 },
    { mes: "2026-08", contratos: 19, volume: 89_400 },
    { mes: "2026-09", contratos: 8, volume: 36_100 },
    { mes: "2026-10", contratos: 6, volume: 27_900 },
    { mes: "2026-11", contratos: 11, volume: 52_800 },
    { mes: "2026-12", contratos: 4, volume: 18_700 },
  ] satisfies Row[],
};

/** G1–G3 · exits per semester turn: base, exits and rate. */
export const exits = {
  columns: [
    { name: "virada", label: "Virada", type: "category" },
    { name: "base", label: "Base de origem", type: "number" },
    { name: "saidas", label: "Saídas", type: "number" },
    { name: "taxa", label: "Taxa de saída", type: "percent" },
  ] satisfies ResultColumn[],
  rows: [
    { virada: "2024.1 → 2024.2", base: 212, saidas: 19, taxa: 9 },
    { virada: "2024.2 → 2025.1", base: 218, saidas: 24, taxa: 11 },
    { virada: "2025.1 → 2025.2", base: 224, saidas: 17, taxa: 7.6 },
    { virada: "2025.2 → 2026.1", base: 229, saidas: 21, taxa: 9.2 },
    { virada: "2026.1 → 2026.2", base: 236, saidas: 16, taxa: 6.8 },
  ] satisfies Row[],
};

/** G4 · students who renewed among those whose contract fell due (contracts-receivables). */
export const renewals = {
  columns: [
    { name: "virada", label: "Virada", type: "category" },
    { name: "venceram", label: "Venceram", type: "number" },
    { name: "renovaram", label: "Renovaram", type: "number" },
    { name: "taxa", label: "Renovação", type: "percent" },
  ] satisfies ResultColumn[],
  rows: [
    { virada: "2025.1 → 2025.2", venceram: 69, renovaram: 52, taxa: 75.4 },
    { virada: "2025.2 → 2026.1", venceram: 81, renovaram: 63, taxa: 77.8 },
    { virada: "2026.1 → 2026.2", venceram: 72, renovaram: 55, taxa: 76.4 },
    { virada: "2026.2 → 2027.1", venceram: 74, renovaram: 51, taxa: 68.9 },
  ] satisfies Row[],
};

/** G11 · people waiting today for a regular class, by stage. */
export const queue = {
  columns: [
    { name: "estagio", label: "Estágio", type: "category" },
    { name: "fila", label: "Aguardando", type: "number" },
    { name: "ppt", label: "Entradas em PPT", type: "number" },
  ] satisfies ResultColumn[],
  rows: [
    { estagio: "Kids 1", fila: 4, ppt: 1 },
    { estagio: "Kids 2", fila: 2, ppt: 0 },
    { estagio: "Teens 1", fila: 3, ppt: 2 },
    { estagio: "Teens 2", fila: 1, ppt: 0 },
    { estagio: "Adults 1", fila: 5, ppt: 2 },
    { estagio: "Adults 2", fila: 2, ppt: 1 },
  ] satisfies Row[],
};

/** G6 · score and attendance by age band (by teacher needs teacher-performance). */
export const indicatorsByAge = {
  columns: [
    { name: "grupo", label: "Faixa etária", type: "category" },
    { name: "score", label: "Score médio", type: "number" },
    { name: "frequencia", label: "Frequência", type: "percent" },
  ] satisfies ResultColumn[],
  rows: [
    { grupo: "Até 11 anos", score: 86, frequencia: 93.4 },
    { grupo: "12 a 17 anos", score: 79, frequencia: 89.1 },
    { grupo: "18 anos ou mais", score: 83, frequencia: 86.7 },
  ] satisfies Row[],
};

export const indicatorsByTeacher = {
  columns: [
    { name: "grupo", label: "Professor", type: "category" },
    { name: "score", label: "Score médio", type: "number" },
    { name: "frequencia", label: "Frequência", type: "percent" },
  ] satisfies ResultColumn[],
  rows: [
    { grupo: "Professora A", score: 88, frequencia: 94.2 },
    { grupo: "Professor B", score: 81, frequencia: 90.5 },
    { grupo: "Professora C", score: 84, frequencia: 88.9 },
    { grupo: "Professor D", score: 77, frequencia: 86.1 },
  ] satisfies Row[],
};
