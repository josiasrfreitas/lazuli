import type { Dimension, Form, Measure, Result } from "../../src/features/agent-answer/contract";
const people: Measure = { name: "students", label: "Alunos", unit: "people" };
const lessons: Measure = { name: "lessons", label: "Aulas", unit: "lessons" };
const school: Dimension = { name: "level", kind: "category", cardinality: 4, label: "Nível" };
const shift: Dimension = { name: "shift", kind: "category", cardinality: 2, label: "Turno" };
const classes: Result = {
  dimensions: [school, shift],
  measures: [{ ...people, aggregation: "sum", additiveAcross: shift.name }],
  rows: [
    { level: "A1", shift: "Manhã", students: 34 },
    { level: "A1", shift: "Tarde", students: 18 },
    { level: "A2", shift: "Manhã", students: 28 },
    { level: "A2", shift: "Tarde", students: 39 },
    { level: "B1", shift: "Manhã", students: 14 },
    { level: "B1", shift: "Tarde", students: 27 },
    { level: "B2", shift: "Manhã", students: 23 },
    { level: "B2", shift: "Tarde", students: 12 },
  ],
};
const periods = ["2026-01", "2026-02", "2026-03", "2026-04", "2026-05", "2026-06"];
const time: Dimension = { name: "month", label: "Mês", kind: "time", cardinality: 6, periods };
const months = [
  { month: "2026-01", lessons: 32 },
  { month: "2026-02", lessons: 48 },
  { month: "2026-04", lessons: 45 },
  { month: "2026-05", lessons: 39 },
  { month: "2026-06", lessons: 52 },
];
const groups: Dimension = { name: "group", label: "Turma", kind: "entity", cardinality: 9 };
const samples = [
  { group: "Turma 1", students: 8, lessons: 13 },
  { group: "Turma 2", students: 11, lessons: 14 },
  { group: "Turma 3", students: 12, lessons: 15 },
  { group: "Turma 4", students: 9, lessons: 12 },
  { group: "Turma 5", students: 15, lessons: 17 },
  { group: "Turma 6", students: 11, lessons: 16 },
  { group: "Turma 7", students: 10, lessons: 11 },
  { group: "Turma 8", students: 14, lessons: 15 },
  { group: "Turma 9", students: 12, lessons: 13 },
];
export const examples: Record<Form, { title: string; result: Result }> = {
  number: {
    title: "Receita de junho",
    result: {
      dimensions: [],
      measures: [{ name: "total", label: "Receita", unit: "money" }],
      rows: [{ total: 48_500 }],
      comparison: { label: "Maio", value: 42_600 },
    },
  },
  bars: {
    title: "Alunos da manhã por nível",
    result: {
      dimensions: [school],
      measures: [people],
      rows: classes.rows.filter((row) => row.shift === "Manhã"),
    },
  },
  grouped: { title: "Alunos por nível e turno", result: classes },
  stacked: { title: "Composição dos níveis por turno", result: classes },
  line: {
    title: "Aulas por mês · março sem dados",
    result: { dimensions: [time], measures: [lessons], rows: months },
  },
  multiples: {
    title: "Aulas mensais por turno",
    result: {
      dimensions: [time, shift],
      measures: [lessons],
      rows: [
        { month: "2026-01", lessons: 32, shift: "Manhã" },
        { month: "2026-02", lessons: 48, shift: "Manhã" },
        { month: "2026-04", lessons: 45, shift: "Manhã" },
        { month: "2026-05", lessons: 39, shift: "Manhã" },
        { month: "2026-06", lessons: 52, shift: "Manhã" },
        { month: "2026-01", lessons: 33, shift: "Tarde" },
        { month: "2026-02", lessons: 17, shift: "Tarde" },
        { month: "2026-04", lessons: 20, shift: "Tarde" },
        { month: "2026-05", lessons: 26, shift: "Tarde" },
        { month: "2026-06", lessons: 13, shift: "Tarde" },
      ],
    },
  },
  table: { title: "Matrículas por nível e turno", result: classes },
  pivot: { title: "Alunos por turno em cada nível", result: classes },
  scatter: {
    title: "Alunos e aulas por turma",
    result: { dimensions: [groups], measures: [people, lessons], rows: samples },
  },
  histogram: {
    title: "Distribuição do tamanho das turmas",
    result: { dimensions: [groups], measures: [people], rows: samples },
  },
  funnel: {
    title: "Da consulta à matrícula",
    result: {
      dimensions: [{ ...school, role: "stage", label: "Etapa" }],
      measures: [{ ...people, label: "Interessados" }],
      rows: [
        { level: "Consulta", students: 120 },
        { level: "Visita", students: 92 },
        { level: "Aula experimental", students: 68 },
        { level: "Matrícula", students: 44 },
      ],
    },
  },
  cohort: {
    title: "Retenção por mês de entrada",
    result: {
      dimensions: [
        { ...school, label: "Entrada", role: "cohort" },
        { ...shift, label: "Período", cardinality: 4, role: "period" },
      ],
      measures: [{ name: "rate", unit: "ratio", label: "Retenção" }],
      rows: [
        { level: "Jan", shift: "M0", rate: 1 },
        { level: "Jan", shift: "M1", rate: 0.89 },
        { level: "Jan", shift: "M2", rate: 0.72 },
        { level: "Jan", shift: "M3", rate: 0.61 },
        { level: "Fev", shift: "M0", rate: 1 },
        { level: "Fev", shift: "M1", rate: 0.92 },
        { level: "Fev", shift: "M2", rate: 0.75 },
        { level: "Mar", shift: "M0", rate: 1 },
        { level: "Mar", shift: "M1", rate: 0.95 },
        { level: "Abr", shift: "M0", rate: 1 },
      ],
    },
  },
};
