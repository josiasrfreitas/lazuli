import assert from "node:assert/strict";
import { test } from "node:test";
import {
  agendaActionRows,
  generationCopy,
  needsGenerationNotice,
} from "../../src/features/class-records/generation-notice.js";

type Row = Parameters<typeof generationCopy>[0];
const base = {
  classId: "class-1",
  className: "Turma A",
  sessionCount: 0,
  pending: false,
  stale: false,
  canGenerate: true,
  request: null,
} as Row;

void test("describes ready, delayed, pending and failed lesson preparation with the right action", () => {
  const cases = [
    {
      name: "unprepared",
      row: base,
      title: "Aulas ainda não preparadas",
      action: "Preparar aulas",
      description:
        "A turma está salva. Tente preparar os encontros para disponibilizá-los na agenda.",
    },
    {
      name: "pending",
      row: { ...base, pending: true },
      title: "Preparando as aulas",
      action: "Preparar aulas",
      description:
        "Os horários da turma e os dias letivos estão sendo organizados. A agenda será atualizada automaticamente.",
    },
    {
      name: "delayed",
      row: { ...base, pending: true, stale: true },
      title: "A preparação está demorando",
      action: "Tentar novamente",
      description: "Você pode tentar novamente. Os encontros existentes serão preservados.",
    },
    {
      name: "failed",
      row: { ...base, request: { status: "FAILED" } as NonNullable<Row["request"]> },
      title: "A preparação das aulas precisa ser retomada",
      action: "Tentar novamente",
      description:
        "A turma está salva. Tente preparar os encontros para disponibilizá-los na agenda.",
    },
    {
      name: "ready",
      row: {
        ...base,
        sessionCount: 2,
        request: { status: "SUCCEEDED" } as NonNullable<Row["request"]>,
      },
      title: "Agenda da turma atualizada",
      action: "Atualizar encontros",
      description: "2 aulas disponíveis na agenda.",
    },
    {
      name: "ready without school days",
      row: { ...base, request: { status: "SUCCEEDED" } as NonNullable<Row["request"]> },
      title: "Nenhum dia letivo compatível",
      action: "Atualizar encontros",
      description: "Confira os horários da turma, o período do semestre e os dias de fechamento.",
    },
  ];
  assert.deepEqual(
    cases.map(({ name, row }) => ({ name, ...generationCopy(row) })),
    cases.map(({ name, title, description, action }) => ({ name, title, description, action })),
  );
});

void test("agenda recovery actions depend on class status even after a dismissed notice or remount", () => {
  const failed = {
    ...base,
    classId: "failed",
    sessionCount: 2,
    request: { status: "FAILED" } as NonNullable<Row["request"]>,
  };
  const completed = {
    ...base,
    classId: "complete",
    sessionCount: 3,
    request: { status: "SUCCEEDED" } as NonNullable<Row["request"]>,
  };
  assert.equal(needsGenerationNotice(completed), false);
  assert.equal(needsGenerationNotice({ ...completed, sessionCount: 0 }), true);
  assert.equal(needsGenerationNotice(failed), true);
  const rows = [base, failed, completed, { ...base, classId: "reader", canGenerate: false }];
  assert.deepEqual(
    agendaActionRows(rows, false).map((row) => [row.classId, generationCopy(row).action]),
    [
      ["class-1", "Preparar aulas"],
      ["failed", "Tentar novamente"],
    ],
  );
  assert.deepEqual(agendaActionRows([completed], true), [completed]);
});
