import assert from "node:assert/strict";
import { it } from "node:test";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { HomeError, type HomeData } from "../../src/features/admin-home/home-parts.js";
import { departureDayLabel } from "../../src/features/admin-home/home-work-model.js";
import { LeadConversion } from "../../src/features/admin-home/home-audience.js";
import { pendingWork } from "../../src/features/admin-home/home-pending-model.js";
import {
  agingTier,
  groupSubtitle,
  homeItemRow,
  lessonRow,
  overdueRow,
  overdueSubtitle,
  PENDING_GROUPS,
} from "../../src/features/admin-home/home-pending-rows.js";
import { HomeSummaryLoading } from "../../src/features/admin-home/home-summary-loading.js";

Object.assign(globalThis, { React });
const emptyMetric = { value: 0, previous: 0, series: [{ month: "2026-10", value: 0 }] };
const data: HomeData = {
  today: "2026-10-23",
  updatedAt: "2026-10-23T15:00:00Z",
  name: "Maria Silva",
  activeStudents: 120,
  studentAges: [
    { id: "children", label: "Crianças", count: 0 },
    { id: "teens", label: "Adolescentes", count: 120 },
    { id: "adults", label: "Adultos", count: 0 },
    { id: "unknown", label: "Não informada", count: 0 },
  ],
  leadConversion: { month: "2026-10", leads: 0, converted: 0 },
  canViewFinance: false,
  agenda: { total: 0, items: [] },
  school: {
    month: "2026-10",
    through: "2026-10-23",
    previousThrough: "2026-09-23",
    partial: true,
    totalStudents: 120,
    students: emptyMetric,
    enrollments: emptyMetric,
    trials: emptyMetric,
  },
  groups: [
    {
      kind: "lessons",
      title: "Aulas por registrar",
      description: "Encontros encerrados.",
      area: "school",
      attention: true,
      total: 2,
      historyTotal: 618,
      items: [],
    },
    {
      kind: "students",
      title: "Alunos sem turma",
      description: "Definir turma.",
      area: "school",
      attention: false,
      total: 7,
      items: [],
    },
  ],
};
void it("shows no conversion rate when the month has no leads", () => {
  const empty = renderToStaticMarkup(<LeadConversion data={data.leadConversion} />);
  assert.match(empty, /Sem leads cadastrados no mês/);
  assert.doesNotMatch(empty, />0%<|NaN|Infinity/);

  const converted = renderToStaticMarkup(
    <LeadConversion data={{ month: "2026-10", leads: 4, converted: 1 }} />,
  );
  assert.match(converted, /25%/);
  assert.match(converted, /1<\/strong> com aluno vinculado/);
});

void it("orders home pending work by urgency instead of queue volume", () => {
  const ranked = pendingWork({
    ...data,
    groups: [
      { ...queue("students"), total: 200 },
      queue("coverage", { kind: "departure", date: "2026-10-23" }),
    ],
  });
  assert.deepEqual(
    ranked.map((work) => work.id),
    ["coverage", "students"],
  );
  assert.equal(ranked[0]?.score, 7);
  assert.equal(ranked[1]?.score, 4);
});

void it("gives every pending group its own icon and a destination", () => {
  const icons = new Set(PENDING_GROUPS.map((group) => group.icon));
  assert.equal(icons.size, PENDING_GROUPS.length);
  const destinations = Object.fromEntries(
    PENDING_GROUPS.map((group) => [group.id, group.destination.href]),
  );
  assert.equal(destinations.overdue, "/alunos?pendencias=overdue");
  assert.equal(destinations.class, "/alunos?pendencias=class");
  assert.equal(destinations.contract, "/alunos?pendencias=contract");
  assert.equal(destinations.lessons, "/aulas");
  assert.equal(destinations.coverage, "/turmas");
  assert.equal(destinations.planning, "/turmas");
  assert.equal(destinations.nextClass, "/alunos?pendencias=nextClass");
});

void it("lists a placement without a class by how long ago it was recorded", () => {
  const item = {
    id: "placement-1",
    title: "Ana Lima",
    detail: "2027.1 · Teens 4",
    date: "2026-10-01",
    action: { kind: "link" as const, href: "/organizacao?semestre=s-1&visao=review" },
  };
  const row = homeItemRow("nextClass", { item, today: "2026-10-23" });
  assert.equal(row?.fact, "Indicado há 22 dias");
  assert.equal(row?.tone, "attention");
  assert.equal(row?.detail, "2027.1 · Teens 4");
  assert.equal(row?.href, "/organizacao?semestre=s-1&visao=review");
  assert.equal(
    homeItemRow("nextClass", { item: { ...item, date: "2026-10-23" }, today: "2026-10-23" })?.fact,
    "Indicado hoje",
  );
  const group = {
    kind: "nextClass" as const,
    title: "Sem turma no próximo semestre",
    description: "Sem turma escolhida.",
    area: "school" as const,
    attention: false,
    total: 1,
    items: [item],
  };
  assert.deepEqual(groupSubtitle(group, "2026-10-23"), [
    { text: "Mais antigo há 22 dias", tone: "attention" },
  ]);
});

void it("colours a pending case by its own urgency tier, never by its group", () => {
  const student = (date: string): Parameters<typeof homeItemRow>[1]["item"] => ({
    id: "aluno-1",
    title: "Ana Lima",
    detail: "Definir a primeira turma",
    date,
    action: { kind: "link", href: "/alunos/aluno-1" },
  });
  const waiting = homeItemRow("students", { item: student("2026-09-20"), today: "2026-10-23" });
  assert.equal(waiting?.tone, "attention");
  assert.equal(waiting?.fact, "Há 33 dias");
  assert.equal(
    homeItemRow("students", { item: student("2026-09-08"), today: "2026-10-23" })?.tone,
    "critical",
  );
  assert.equal(waiting?.href, "/alunos/aluno-1?voltar=%2F");
  assert.equal(
    homeItemRow("students", { item: student("2026-10-20"), today: "2026-10-23" })?.tone,
    "calm",
  );
  const contract = homeItemRow("contracts", { item: student("2026-10-13"), today: "2026-10-23" });
  assert.equal(contract?.tone, "attention");
  assert.equal(contract?.href, "/alunos/aluno-1?criarContrato=1&voltar=%2F");
});

void it("keeps the overdue amount and a short fact on one case line", () => {
  const row = overdueRow({
    contractId: "c-1",
    studentId: "s-1",
    studentName: "Bruno Gomes",
    installmentCount: 2,
    balanceCents: 76_000,
    overdueDays: 95,
  });
  assert.equal(row.fact, "95 dias");
  assert.equal(row.tone, "critical");
  assert.equal(row.href, "/alunos/s-1?secao=financeiro&voltar=%2F");
  assert.match(row.amount ?? "", /760,00/u);
  assert.equal(agingTier([{ count: 3 }, { count: 0 }, { count: 0 }, { count: 0 }]), "info");
  assert.equal(agingTier([{ count: 3 }, { count: 1 }, { count: 0 }, { count: 0 }]), "attention");
  assert.equal(agingTier([{ count: 0 }, { count: 0 }, { count: 0 }, { count: 1 }]), "critical");
});

void it("sums up a closed group in one terse fact, urgent parts in their tier", () => {
  const students = {
    kind: "students" as const,
    title: "Alunos sem turma",
    description: "Definir turma.",
    area: "school" as const,
    attention: false,
    total: 2,
    items: [
      {
        id: "a-1",
        title: "Ana",
        detail: "Definir a primeira turma",
        date: "2026-09-20",
        action: { kind: "link" as const, href: "/alunos/a-1" },
      },
    ],
  };
  assert.deepEqual(groupSubtitle(students, "2026-10-23"), [
    { text: "Mais antigo há 33 dias", tone: "attention" },
  ]);
  assert.deepEqual(groupSubtitle({ ...students, items: [] }, "2026-10-23"), [
    { text: "Definir turma." },
  ]);
  assert.deepEqual(overdueSubtitle("R$ 10,00", null), [{ text: "R$ 10,00" }]);
});

void it("lists an unrecorded lesson with its teacher and date", () => {
  const row = lessonRow(
    {
      id: "aula-1",
      classId: "turma-1",
      className: "Teens 4",
      date: "2026-10-05",
      startTime: "19:00",
      endTime: "20:30",
      ageDays: 18,
      priority: "high",
      missing: ["chamada", "progresso"],
    },
    "Mariana Costa",
  );
  assert.match(row.title, /^Mariana Costa · seg 05\/10 · Teens 4$/u);
  assert.equal(row.tone, "critical");
  assert.equal(row.href, "/turmas/turma-1?secao=aulas&aula=aula-1&voltar=%2F");
});

void it("shows departure distance across future, current and past school dates", () => {
  assert.equal(departureDayLabel("2026-10-20", "2026-10-25"), "Daqui a 5 dias");
  assert.equal(departureDayLabel("2026-10-20", "2026-10-20"), "Hoje");
  assert.equal(departureDayLabel("2026-10-20", "2026-10-15"), "Há 5 dias");
});

void it("keeps loading and failed dashboard data distinct", () => {
  const loading = renderToStaticMarkup(<HomeSummaryLoading />);
  assert.match(loading, /Carregando indicadores da escola/);
  assert.doesNotMatch(loading, /Nenhuma pendência/);
  const failed = renderToStaticMarkup(
    <HomeError retry={() => {}}>Não foi possível carregar o Início.</HomeError>,
  );
  assert.match(failed, /role="alert"/);
  assert.match(failed, /Não foi possível carregar o Início/);
  assert.match(failed, /Tentar novamente/);
  const stale = renderToStaticMarkup(
    <HomeError retry={() => {}}>
      Não foi possível atualizar o Início. Os dados exibidos podem estar desatualizados.
    </HomeError>,
  );
  assert.match(stale, /podem estar desatualizados/);
});

function queue(
  kind: HomeData["groups"][number]["kind"],
  timing?: HomeData["groups"][number]["items"][number]["timing"],
): HomeData["groups"][number] {
  return {
    kind,
    title: kind,
    description: kind,
    area: "school",
    attention: false,
    total: 1,
    items: [
      {
        id: kind,
        title: `Caso ${kind}`,
        detail: "Caso de teste",
        date: null,
        action: { kind: "link", href: "/turmas" },
        ...(timing && { timing }),
      },
    ],
  };
}
