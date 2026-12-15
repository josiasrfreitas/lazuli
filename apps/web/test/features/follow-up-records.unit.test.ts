import assert from "node:assert/strict";
import { it } from "node:test";
import {
  filterRecords,
  followUpSummary,
  interventionRecord,
  newestFirst,
  occurrenceRecord,
  type FollowUpRecord,
} from "../../src/features/pedagogical-follow-up/follow-up-records.js";

const TODAY = "2026-12-15";
function occurrence(
  id: string,
  {
    date,
    status,
    title = id,
  }: { date: string; status: "OPEN" | "FOLLOWING_UP" | "CLOSED"; title?: string },
): FollowUpRecord {
  return occurrenceRecord({
    id,
    title,
    account: "Não abriu o áudio em casa.",
    category: "HOMEWORK",
    status,
    occurredOn: null,
    // Recorded today, about a lesson of another day: the lesson is when it happened.
    createdAt: new Date("2026-12-15T12:00:00Z"),
    classSession: { date: new Date(date) },
    recordedBy: { name: "Rafael Mendes" },
  });
}
const intervention = interventionRecord({
  id: "care",
  title: "Roteiro de fala",
  treatment: "Conversa guiada no início das aulas.",
  performedOn: new Date("2026-11-26"),
  responsible: { name: "Coordenação" },
});

const ids = (found: FollowUpRecord[]): string[] => found.map((row) => row.id);

void it("summarizes what is open, what was done and what came last", () => {
  const rows = [
    occurrence("old", { date: "2026-11-24", status: "CLOSED" }),
    occurrence("new", { date: "2026-12-10", status: "OPEN", title: "Sem a tarefa" }),
    intervention,
  ];
  assert.equal(
    followUpSummary(rows, TODAY),
    "1 em aberto de 2 · 1 intervenção · última há 5 dias: Sem a tarefa",
  );
  assert.equal(followUpSummary([], TODAY), "Nenhuma ocorrência registrada");
  assert.equal(
    followUpSummary([intervention], TODAY),
    "Nenhuma ocorrência registrada · 1 intervenção",
  );
  assert.equal(
    followUpSummary([occurrence("y", { date: "2026-12-14", status: "CLOSED" })], TODAY),
    "Nenhuma em aberto · 0 intervenções · última ontem: y",
  );
});

void it("orders both kinds by when they happened and filters without accents", () => {
  const rows = newestFirst([
    intervention,
    occurrence("old", { date: "2026-11-24", status: "FOLLOWING_UP" }),
    occurrence("new", { date: "2026-12-10", status: "CLOSED" }),
  ]);
  assert.deepEqual(ids(rows), ["new", "care", "old"]);
  assert.deepEqual(ids(filterRecords(rows, { filter: "open", search: "" })), ["old"]);
  assert.deepEqual(ids(filterRecords(rows, { filter: "intervention", search: "" })), ["care"]);
  assert.deepEqual(ids(filterRecords(rows, { filter: "all", search: " AUDIO  casa" })), [
    "new",
    "old",
  ]);
});
