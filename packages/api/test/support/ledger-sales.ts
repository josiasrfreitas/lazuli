import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readAcquiredStages } from "@lazuli/db/material-purchases";
import type { LedgerCharge, LedgerEnrollment, StudentLedger } from "@lazuli/validators";
import { newCharge, type LedgerPage } from "./ledger-scenario.js";
import type { Scene } from "./restructure-scenario.js";

export const contract = {
  lines: [
    ["2025-12-31", 30_000],
    ["2026-01-31", 30_000],
  ] as [string, number][],
  interestPct: 2,
  discountPct: 10,
  term: ["2025-12-01", "2026-06-30"] as [string, string],
};
export const TODAY = "2026-01-30";
export const PERSON = {
  name: "Tia de teste",
  documentType: "CPF" as const,
  documentNumber: "52998224725",
  phone: "82999990000",
};
export type Facts = { enrollments: LedgerEnrollment[]; charges: LedgerCharge[] };
export type Extra = Parameters<LedgerPage["save"]>[1];
export const factsOf = ({ enrollments, charges, balances }: StudentLedger): object => ({
  enrollments,
  charges,
  balances,
});
export const lastChange = ({ changes }: StudentLedger): string => changes.at(-1)!.id;

/** Saved as previewed, then undone to what there was and redone to the same. */
export async function assertAdds(
  page: LedgerPage,
  { extra, ...wanted }: Facts & { extra?: Extra },
): Promise<void> {
  const before = page.ledger;
  await page.save(wanted, extra);
  const saved = page.ledger;
  assert.deepEqual(factsOf(await page.revert(lastChange(saved))), factsOf(before));
  assert.deepEqual(factsOf(await page.revert(lastChange(saved))), factsOf(saved));
}

export const plus = ({ enrollments, charges }: Facts, ...rows: LedgerCharge[]): Facts => ({
  enrollments,
  charges: [...charges, ...rows],
});

export async function student(scene: Scene): Promise<string> {
  const { id } = await scene.tx.student.create({ data: { fullName: "Aluna sem contrato" } });
  return id;
}
export async function catalogBook(scene: Scene, name = "Essentials 1"): Promise<string> {
  const key = randomUUID();
  const product = await scene.tx.productLine.create({
    data: {
      key,
      name: key,
      tracks: {
        create: { name: key, stages: { create: { name, internalCode: "E1", sequence: 1 } } },
      },
    },
    include: { tracks: { include: { stages: true } } },
  });
  return product.tracks[0]!.stages[0]!.id;
}
export async function acquired(scene: Scene, studentId: string): Promise<string[]> {
  const stages = await readAcquiredStages(scene.tx, [studentId]);
  return [...(stages.get(studentId) ?? [])];
}
export const payerOf = ({ ledger }: LedgerPage): StudentLedger["details"]["payer"] =>
  ledger.details.payer;
export const three = (change: Partial<LedgerCharge>): LedgerCharge[] =>
  ["2026-02-10", "2026-03-10", "2026-04-10"].map((due) => newCharge({ due, ...change }));
