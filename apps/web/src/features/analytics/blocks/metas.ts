import copyPt from "../../../i18n/pt";
import { SAME_DAYS, type Shape } from "./block-loading";

/*
 * What each fixed block is called, what it counts and the shape it loads in. Apart from the
 * drawings, so a section can show its own shape while its code is still on the way.
 */

export type BlockMeta = { id: string; title: string; caption: string };
/** What a block is called and the shape it loads in. */
export type ShapedMeta = BlockMeta & { shape: Shape };

export const RECEIPTS: ShapedMeta = {
  id: "recebimentos",
  title: copyPt.receiptsAndForecasting,
  caption: copyPt.blocksReceiptsCaption,
  shape: {
    figures: [
      { value: 8, label: 17, detail: SAME_DAYS },
      { value: 8, label: 18 },
    ],
    legend: [copyPt.received, copyPt.blocksMonthInProgress, copyPt.blocksDueInMonth],
    body: { kind: "plot" },
    exports: true,
  },
};

export const RESULT: ShapedMeta = {
  id: "resultado",
  title: copyPt.blocksResult,
  caption: copyPt.blocksResultCaption,
  shape: {
    figures: [
      { value: 8, label: 16 },
      { value: 8, label: 18, detail: SAME_DAYS },
    ],
    body: { kind: "plot" },
    note: copyPt.blocksOnlyRecordedExpenses,
    exports: true,
  },
};

export const EXPENSES: ShapedMeta = {
  id: "despesas",
  title: copyPt.blocksExpenses,
  caption: copyPt.blocksExpensesCaption,
  shape: {
    figures: [
      { value: 8, label: 13, detail: SAME_DAYS },
      { value: 8, label: 17 },
    ],
    legend: [copyPt.paid, copyPt.blocksMonthInProgress],
    body: { kind: "plot" },
    exports: true,
  },
};

export const MONTH_MONEY: ShapedMeta = {
  id: "dinheiro-mes",
  title: copyPt.blocksMonthMoney,
  caption: copyPt.blocksMonthMoneyCaption,
  shape: {
    figures: [
      { value: 8, label: 17, detail: SAME_DAYS },
      { value: 8, label: 18 },
      { value: 8, label: 12 },
    ],
    legend: [copyPt.received, copyPt.blocksExpensesPaid, copyPt.blocksMonthInProgress],
    body: { kind: "plot" },
  },
};

export const CATEGORIES: ShapedMeta = {
  id: "categorias",
  title: copyPt.blocksCategories,
  caption: copyPt.blocksCategoriesCaption,
  shape: { body: { kind: "ring", size: "large", parts: 6, detail: 3 }, exports: true },
};

export const OVERDUE: ShapedMeta = {
  id: "vencido",
  title: copyPt.blocksOverdueBooked,
  caption: copyPt.blocksOverdueCaption,
  shape: {
    figures: [
      { value: 8, label: 10 },
      { value: 2, label: 17 },
    ],
    body: { kind: "bars", rows: 4 },
    exports: true,
  },
};

export const DEBTORS: ShapedMeta = {
  id: "maiores-saldos",
  title: copyPt.blocksDebtors,
  caption: copyPt.blocksDebtorsCaption,
  shape: { body: { kind: "bars", rows: 5 }, exports: true },
};

export const UPCOMING: ShapedMeta = {
  id: "a-vencer",
  title: copyPt.blocksUpcoming,
  caption: copyPt.blocksUpcomingCaption,
  shape: {
    figures: [
      { value: 8, label: 27 },
      { value: 7, label: 9 },
    ],
    body: { kind: "bars", rows: 4 },
  },
};

export const ACTIVE: ShapedMeta = {
  id: "alunos-em-turma",
  title: copyPt.blocksStudentsInClass,
  caption: copyPt.blocksStudentsInClassCaption,
  shape: {
    figures: [
      { value: 3, label: 16 },
      { value: 3, label: 18 },
    ],
    legend: [copyPt.blocksEndOfMonth, copyPt.blocksMonthInProgress],
    body: { kind: "plot" },
  },
};

export const REENROLLMENT: ShapedMeta = {
  id: "rematricula",
  title: copyPt.reEnrollment,
  caption: copyPt.blocksReenrollmentCaption,
  shape: {
    figures: [
      { value: 3, label: 13 },
      { value: 2, label: 18 },
      { value: 2, label: 14 },
    ],
    body: { kind: "bars", rows: 6, columns: true, total: true },
  },
};

export const RETENTION: ShapedMeta = {
  id: "permanencia",
  title: copyPt.retention,
  caption: copyPt.analyticsRetentionBlockCaption,
  shape: {
    figures: [
      { value: 3, label: 11 },
      { value: 2, label: 5 },
      { value: 2, label: 5 },
      { value: 3, label: 16 },
    ],
    body: { kind: "bars", rows: 3 },
  },
};

export const EXIT_REASONS: ShapedMeta = {
  id: "motivos-saida",
  title: copyPt.exitReasonsTitle,
  caption: copyPt.exitReasonsCaption,
  shape: { body: { kind: "bars", rows: 3, columns: true } },
};

export const PLACES: ShapedMeta = {
  id: "espera-vagas",
  title: copyPt.blocksPlaces,
  caption: copyPt.blocksPlacesCaption,
  shape: {
    figures: [
      { value: 2, label: 19 },
      { value: 2, label: 13 },
      { value: 1, label: 10 },
      { value: 1, label: 18 },
    ],
    body: { kind: "pairs", rows: 5 },
  },
};

export const AGES: ShapedMeta = {
  id: "idades",
  title: copyPt.studentsByAgeGroup,
  caption: copyPt.blocksAgesCaption,
  shape: { body: { kind: "ring", size: "small", parts: 3 } },
};

export const AGES_STACKED: ShapedMeta = {
  ...AGES,
  shape: { body: { kind: "ring", size: "stacked", parts: 3 } },
};

export const CLASSES: ShapedMeta = {
  id: "turmas-com-vaga",
  title: copyPt.blocksOpenClasses,
  caption: copyPt.blocksOpenClassesCaption,
  shape: {
    figures: [
      { value: 1, label: 14 },
      { value: 3, label: 15 },
      { value: 2, label: 13 },
    ],
    body: { kind: "bars", rows: 5, columns: true },
  },
};

export const LEADS: ShapedMeta = {
  id: "captacao",
  title: copyPt.blocksLeads,
  caption: copyPt.blocksLeadsCaption,
  shape: {
    figures: [
      { value: 2, label: 22 },
      { value: 1, label: 17 },
    ],
    body: { kind: "bars", rows: 5, columns: true },
  },
};

export const LESSONS: ShapedMeta = {
  id: "aulas-sem-chamada",
  title: copyPt.blocksUnmarkedLessons,
  caption: copyPt.blocksUnmarkedLessonsCaption,
  shape: {
    figures: [
      { value: 1, label: 20 },
      { value: 1, label: 24 },
    ],
    body: { kind: "bars", rows: 1 },
  },
};

export const PRESENCE: ShapedMeta = {
  id: "presenca",
  title: copyPt.attendance3,
  caption: copyPt.blocksPresenceCaption,
  shape: {
    figures: [{ value: 3, label: 23, detail: copyPt.blocksStudentsCovered }],
    body: { kind: "plot" },
  },
};

export const GRADES: ShapedMeta = {
  id: "notas",
  title: copyPt.grades,
  caption: copyPt.blocksGradesCaption,
  shape: {
    figures: [{ value: 4, label: 19, detail: copyPt.blocksStudentsCovered }],
    body: { kind: "bars", rows: 3 },
  },
};
