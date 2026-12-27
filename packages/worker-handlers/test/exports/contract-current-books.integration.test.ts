import assert from "node:assert/strict";
import { after, test } from "node:test";
import { db } from "@lazuli/db";
import { previewStudentContract } from "@lazuli/domain";
import type { LedgerCharge } from "@lazuli/validators";
import { strFromU8, unzipSync } from "fflate";
import { catalogBook, contract, plus, type Facts } from "../../../api/test/support/ledger-sales.js";
import {
  ledgerPage,
  newCharge,
  type LedgerPage,
} from "../../../api/test/support/ledger-scenario.js";
import { now, scenario, type Scene } from "../../../api/test/support/restructure-scenario.js";
import { studentContractExamples } from "../../../domain/test/support/student-contract-examples.js";
import { studentContractDocx } from "../../src/exports/contract/docx.js";

void after(() => db.$disconnect());

/** What the generated Word says today, with the parts other than the books taken from an example. */
async function wordOf(scene: Scene, { studentId }: LedgerPage): Promise<string> {
  const summary = await scene.service.studentSummary({ studentId, now });
  const terms = summary.contracts[0]!.draftTerms!;
  const preview = previewStudentContract({
    ...studentContractExamples.EX1,
    materialOffers: [],
    stages: terms.stages,
    materialInstallmentsCents: terms.materialInstallmentsCents,
    priorMaterialPayments: terms.priorMaterialPayments,
  });
  assert.deepEqual(preview.pending, []);
  const file = await studentContractDocx(preview, "37876528-62af-406c-84f9-8ff57f0c99bc");
  const xml = strFromU8(unzipSync(file)["word/document.xml"]!);
  return xml.replaceAll(/<[^>]+>/gu, " ").replaceAll(/\s+/gu, " ");
}

type Sold = { stageId: string; rows: LedgerCharge[]; soldBeforeIds?: string[] };
async function sell(page: LedgerPage, { stageId, rows, soldBeforeIds = [] }: Sold): Promise<void> {
  await page.save(plus(page.ledger, ...rows), {
    books: [{ stageIds: [stageId], chargeIds: rows.map(({ id }) => id), soldBeforeIds }],
  });
}
const bookRows = (page: LedgerPage, amounts: number[]): LedgerCharge[] =>
  amounts.map((cents, index) =>
    newCharge({
      kind: "MATERIAL",
      description: "Essentials 1",
      enrollmentId: page.ledger.enrollments[0]!.id,
      due: `2026-0${index + 2}-10`,
      cents,
    }),
  );
const changed = (
  { ledger }: LedgerPage,
  { id, change }: { id: string; change: Partial<LedgerCharge> },
): Facts => ({
  enrollments: ledger.enrollments,
  charges: ledger.charges.map((row) => (row.id === id ? { ...row, ...change } : row)),
});

void test("a second copy of a book leaves with both sales, and nothing filled by hand", async () => {
  await scenario(contract, async (scene) => {
    const page = await ledgerPage(scene);
    const stageId = await catalogBook(scene);
    await sell(page, { stageId, rows: bookRows(page, [3333, 3333, 3335]) });
    const { id } = await scene.tx.order.findFirstOrThrow({ where: { material: { stageId } } });
    await sell(page, { stageId, rows: bookRows(page, [9000]), soldBeforeIds: [id] });
    const word = await wordOf(scene, page);
    assert.match(word, /E1 \/ E1/);
    assert.match(word, /R\$ 190,01/u);
    assert.match(word, /2 × R\$ 33,33 \+ 1 × R\$ 33,35 \+ 1 × R\$ 90,00/u);
  });
});

void test("a canceled installment leaves the Word, and a forgiven one stays", async () => {
  await scenario(contract, async (scene) => {
    const page = await ledgerPage(scene);
    const rows = bookRows(page, [3333, 3333, 3335]);
    await sell(page, { stageId: await catalogBook(scene), rows });
    const [{ id }] = rows as [LedgerCharge];
    await page.save(changed(page, { id, change: { canceled: true, bookKept: true } }));
    assert.match(await wordOf(scene, page), /2 × R\$ 33,33 \+ 1 × R\$ 33,35/u);
    await page.save(changed(page, { id, change: { canceled: false, bookKept: undefined } }));
    await page.save(changed(page, { id, change: { canceled: true } }));
    const word = await wordOf(scene, page);
    assert.match(word, /R\$ 66,68/u);
    assert.match(word, /1 × R\$ 33,33 \+ 1 × R\$ 33,35/u);
    assert.doesNotMatch(word, /R\$ 100,01/u);
  });
});
