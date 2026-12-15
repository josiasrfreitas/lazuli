import assert from "node:assert/strict";
import { it } from "node:test";
import { departureDayLabel } from "../../src/features/admin-home/home-work-model.js";
import {
  homeItemRow,
  lessonRow,
  overdueRow,
  PENDING_GROUPS,
} from "../../src/features/admin-home/home-pending-rows.js";

void it("gives every pending group a destination", () => {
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
