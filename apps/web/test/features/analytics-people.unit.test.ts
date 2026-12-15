import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  campaignRows,
  enoughRecords,
  openClasses,
  placeRows,
  weeklyPresence,
} from "../../src/features/analytics/blocks/people-model.js";

const stage = (
  label: string,
  { confirmed = 0, pending = 0, notContinuing = 0 },
): Parameters<typeof campaignRows>[0][number] => ({
  id: label,
  label,
  confirmed,
  pending,
  notContinuing,
  total: confirmed + pending + notContinuing,
});

void describe("rematrícula por estágio", () => {
  const groups = [
    stage("A1", { confirmed: 9, pending: 1 }),
    stage("A2", { confirmed: 2, pending: 7, notContinuing: 1 }),
    stage("B1", { confirmed: 4 }),
    stage("B2", { pending: 3, notContinuing: 2 }),
  ];

  void it("começa por quem mais falta responder", () => {
    const rows = campaignRows(groups, { limit: 4, rest: "Outros" });
    assert.deepEqual(
      rows.map((row) => row.label),
      ["A2", "B2", "A1", "B1"],
    );
  });

  void it("junta o excedente numa linha e conserva o total da campanha", () => {
    const rows = campaignRows(groups, { limit: 3, rest: "Outros" });
    assert.deepEqual(rows.at(-1), {
      id: "rest",
      label: "Outros",
      confirmed: 13,
      pending: 1,
      notContinuing: 0,
      total: 14,
    });
    assert.equal(
      rows.reduce((sum, row) => sum + row.total, 0),
      29,
    );
  });
});

void describe("espera e vagas", () => {
  void it("põe a fila primeiro e mantém o estágio que só tem vaga", () => {
    const rows = placeRows(
      [
        { id: "a", label: "A1", waiting: 2 },
        { id: "b", label: "A2", waiting: 5 },
        { id: "c", label: "B1", waiting: 0 },
      ],
      [
        { id: "a", label: "A1", seats: 4 },
        { id: "d", label: "B2", seats: 6 },
        { id: "c", label: "B1", seats: 0 },
      ],
    );
    assert.deepEqual(rows, [
      { id: "b", label: "A2", waiting: 5, seats: 0 },
      { id: "a", label: "A1", waiting: 2, seats: 4 },
      { id: "d", label: "B2", waiting: 0, seats: 6 },
    ]);
  });
});

void describe("classes and classroom", () => {
  void it("puts the emptiest class first and leaves the full ones out", () => {
    const { rows, free, halfEmpty } = openClasses([
      { id: "full", name: "Full", occupancy: 10, capacity: 10 },
      { id: "over", name: "Over", occupancy: 11, capacity: 10 },
      { id: "half", name: "Half", occupancy: 5, capacity: 10 },
      { id: "empty", name: "Empty", occupancy: 1, capacity: 8 },
      { id: "almost", name: "Almost", occupancy: 9, capacity: 10 },
    ]);
    assert.deepEqual(
      rows.map((row) => row.id),
      ["empty", "half", "almost"],
    );
    assert.equal(free, 13);
    assert.equal(halfEmpty, 2);
  });

  void it("weighs each week by its marks, every group together", () => {
    const weeks = weeklyPresence([
      { week: "2026-03-09", present: 9, marked: 10 },
      { week: "2026-03-02", present: 1, marked: 2 },
      { week: "2026-03-02", present: 7, marked: 8 },
      { week: "2026-03-16", present: 0, marked: 0 },
    ]);
    assert.deepEqual(weeks, [
      { week: "2026-03-02", present: 8, marked: 10, share: 0.8 },
      { week: "2026-03-09", present: 9, marked: 10, share: 0.9 },
    ]);
  });

  void it("draws the classroom only with records of at least half of the students", () => {
    assert.equal(enoughRecords({ covered: 49, base: 100 }), false);
    assert.equal(enoughRecords({ covered: 50, base: 100 }), true);
    assert.equal(enoughRecords({ covered: 0, base: 0 }), false);
  });
});
