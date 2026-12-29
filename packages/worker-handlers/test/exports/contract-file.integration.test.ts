import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";
import { strFromU8, unzipSync } from "fflate";
import { db } from "@lazuli/db";
import { settleRegistrations } from "@lazuli/db/registrations";
import { missingStudentContractFields, previewStudentContract } from "@lazuli/domain";
import {
  contractPreviewSnapshotSchema,
  type LedgerCharge,
  type LedgerEnrollment,
  type LedgerSheet,
} from "@lazuli/validators";
import { finance, readContractDraftTerms } from "../../../api/src/finance/index.js";
import { ledgerPage, newCharge } from "../../../api/test/support/ledger-scenario.js";
import { now, type Scene } from "../../../api/test/support/restructure-scenario.js";
import { rolledBack, siblingsFixture } from "../../../api/test/support/termination-fixture.js";
import { studentContractExamples } from "../../../domain/test/support/student-contract-examples.js";
import { studentContractDocx } from "../../src/exports/contract/docx.js";

void after(() => db.$disconnect());

type Asked = {
  /** Charges of the enrollment, and the books made of them by the code of each book. */
  charges: (own: (change: Partial<LedgerCharge>) => LedgerCharge) => LedgerCharge[];
  monthly?: number | null;
  terms?: LedgerEnrollment["rules"][number]["terms"];
  sheet?: Partial<LedgerSheet>;
};
type File = { missing: string[]; text: () => Promise<string> };
const TERMS = { lateFee: 500, interest: 580, punctuality: 1_450, discount: 1_000 };
const NO_TERMS = { lateFee: null, interest: null, punctuality: null, discount: null };
const CODES = ["BOOK1", "BOOK2"];

/** Saves an enrollment by its sheet and opens the Word file as whoever signs it reads it. */
async function contractFile(
  { charges, monthly = 30_000, terms = TERMS, sheet }: Asked,
  work: (file: File) => Promise<void>,
): Promise<void> {
  await rolledBack(async (tx) => {
    const school = await siblingsFixture(tx);
    const { stage } = await tx.pedagogicalProgress.findFirstOrThrow({
      where: { enrollmentId: school.enrollmentId },
      include: { stage: true },
    });
    const stages: string[] = [];
    for (const [index, internalCode] of CODES.entries()) {
      const { id } = await tx.stage.create({
        data: {
          trackId: stage.trackId,
          name: internalCode,
          internalCode,
          sequence: index + 2,
        },
      });
      stages.push(id);
    }
    const { id: studentId } = await tx.student.create({
      data: { fullName: "Aluno Novo", status: "INACTIVE" },
    });
    await settleRegistrations(tx, [studentId]);
    const service = finance(tx, school.actorId);
    const page = await ledgerPage(
      { tx, service, contractId: school.contractId } as Scene,
      studentId,
    );
    const stayId = randomUUID();
    const row: LedgerEnrollment = {
      id: randomUUID(),
      contractId: randomUUID(),
      classes: [
        {
          id: stayId,
          classId: school.classId,
          name: page.ledger.classes.find(({ id }) => id === school.classId)!.name,
          from: "2026-01-12",
          to: null,
        },
      ],
      agreed: true,
      start: "2026-01-10",
      end: "2026-06-30",
      endedOn: null,
      monthly,
      former: [],
      rules: [{ from: null, terms }],
      risk: false,
      credits: [],
    };
    const owed = charges((change) =>
      newCharge({ enrollmentId: row.id, description: "", ...change }),
    );
    const books = CODES.map((code, index) => ({
      stageIds: [stages[index]!],
      chargeIds: owed
        .filter(({ kind, description }) => kind === "MATERIAL" && description === code)
        .map(({ id }) => id),
      seenPriceCents: 100,
    }));
    await page.save(
      { enrollments: [row], charges: owed },
      {
        payerId: school.payerId,
        books: books.filter(({ chargeIds }) => chargeIds.length > 0),
        sheet: {
          enrollmentId: row.id,
          agreedOn: "2026-01-30",
          stages: [{ stayId, stageId: stages[0]! }],
          ...sheet,
        },
      },
    );
    const drafted = await readContractDraftTerms(tx, {
      studentId,
      contractId: row.contractId!,
      now,
    });
    const { student, contractingParty } = studentContractExamples.EX1;
    const input = {
      ...drafted,
      student,
      contractingParty,
      enrollmentFeeCents: drafted.enrollmentFeeCents ?? 0,
      materialOffers: [],
      contractualObservations: "",
      imageClause: "omitted" as const,
      issuedOn: "2026-01-30",
    };
    await work({
      missing: missingStudentContractFields(input),
      text: async () => {
        const { financialRules: _rules, ...printable } = input;
        const snapshot = contractPreviewSnapshotSchema.parse(printable);
        const bytes = await studentContractDocx(previewStudentContract(snapshot), randomUUID());
        const xml = strFromU8(unzipSync(bytes)["word/document.xml"]!);
        return xml.replaceAll("</w:p>", "\n").replaceAll(/<[^>]+>/gu, "");
      },
    });
  });
}

const has = (text: string, lines: string[]): void => {
  for (const line of lines) assert.ok(text.includes(line), `${line}\n---\n${text.slice(0, 2500)}`);
};
type Own = Parameters<Asked["charges"]>[0];
const tuitions = (own: Own): LedgerCharge[] =>
  ["2026-02-10", "2026-03-10", "2026-04-10"].map((due) =>
    own({ kind: "TUITION", due, cents: 30_000 }),
  );
const book =
  (own: Own) =>
  (description: string, { due, cents = 20_000 }: { due: string; cents?: number }): LedgerCharge =>
    own({ kind: "MATERIAL", description, due, cents });

void test("the Word file asks for what the sheet does, with each discount apart", async () => {
  await contractFile(
    {
      charges: (own) => [
        ...tuitions(own),
        own({ kind: "ENROLLMENT_FEE", due: "2026-02-05", cents: 12_000 }),
        ...["BOOK1", "BOOK2"].flatMap((code) => [
          book(own)(code, { due: "2026-02-10" }),
          book(own)(code, { due: "2026-03-10" }),
        ]),
      ],
    },
    async (file) => {
      assert.deepEqual(file.missing, []);
      has(await file.text(), [
        "R$ 120,00",
        "INTEGRAL: R$ 870,00",
        "PAGAMENTO: 3 × R$ 290,00",
        "INTEGRAL: R$ 800,00",
        "PAGAMENTO: 2 × R$ 400,00 (BOOK1 / BOOK2)",
        "O valor mensal do curso é de R$ 300,00, com desconto fixo de R$ 10,00, ficando em R$ 290,00. Contudo,",
        "reduzindo o valor da mensalidade para R$ 275,50. Em caso de atraso, além da perda do desconto de pontualidade, incidem multa",
        "Desconto fixo de R$ 10,00 em cada mensalidade, qualquer que seja o dia do pagamento: de R$ 300,00 por R$ 290,00. Com o desconto de pontualidade, de mais R$ 14,50, a mensalidade fica em R$ 275,50.",
      ]);
    },
  );
});

void test("a discount of its own in one installment keeps the clause of the draft", async () => {
  await contractFile(
    {
      terms: { ...TERMS, punctuality: null },
      charges: (own) => [
        ...tuitions(own).slice(1),
        own({
          kind: "TUITION",
          due: "2026-02-10",
          cents: 30_000,
          own: { discount: 5_000 },
          discountTitle: "Acerto",
        }),
      ],
    },
    async (file) => {
      const text = await file.text();
      has(text, [
        "PAGAMENTO: 1 × R$ 250,00 + 2 × R$ 290,00",
        "O valor mensal do curso é de R$ 300,00. Contudo,",
      ]);
    },
  );
});

void test("without an on-time discount the clause has only the fixed one, over a scholarship too", async () => {
  await contractFile(
    {
      monthly: 27_000,
      terms: { ...TERMS, punctuality: null },
      sheet: { scholarship: { pct: 10, monthly: 30_000, agreement: "Convênio" } },
      charges: (own) => tuitions(own).map((row) => ({ ...row, cents: 27_000 })),
    },
    async (file) => {
      const text = await file.text();
      has(text, [
        "O valor mensal do curso é de R$ 270,00, com desconto fixo de R$ 10,00, ficando em R$ 260,00. Em caso de atraso, incidem multa moratória de 2%",
      ]);
      assert.ok(!text.includes("Contudo, será concedido desconto de pontualidade"));
    },
  );
});

void test("books paid on other days or in other amounts are told apart", async () => {
  await contractFile(
    {
      terms: NO_TERMS,
      charges: (own) => [
        ...tuitions(own),
        book(own)("BOOK1", { due: "2026-02-10" }),
        book(own)("BOOK1", { due: "2026-03-10" }),
        book(own)("BOOK2", { due: "2026-04-15", cents: 35_000 }),
      ],
    },
    async (file) => {
      assert.deepEqual(file.missing, []);
      const text = await file.text();
      has(text, [
        "PAGAMENTO: 3 × R$ 300,00",
        "INTEGRAL: R$ 750,00",
        "PAGAMENTO: BOOK1: 2 × R$ 200,00 a partir de 10/02/2026; BOOK2: 1 × R$ 350,00 em 15/04/2026",
      ]);
      assert.ok(!text.includes("Desconto fixo"));
    },
  );
});

void test("a full scholarship has its file, with the scholarship and the book", async () => {
  await contractFile(
    {
      monthly: null,
      terms: NO_TERMS,
      sheet: { scholarship: { pct: 100, monthly: 30_000, agreement: "Convênio" } },
      charges: (own) => [
        book(own)("BOOK1", { due: "2026-02-10" }),
        book(own)("BOOK1", { due: "2026-03-10" }),
      ],
    },
    async (file) => {
      assert.deepEqual(file.missing, []);
      has(await file.text(), [
        "BOOK1",
        "INTEGRAL: R$ 0,00",
        "PAGAMENTO: SEM COBRANÇA (BOLSA DE 100%)",
        "DATA DE VENCIMENTO: SEM COBRANÇA (BOLSA DE 100%)",
        "PAGAMENTO: 2 × R$ 200,00",
        "Bolsa de 100%: a mensalidade de R$ 300,00 não é cobrada neste contrato.",
      ]);
    },
  );
});

void test("a contract without tuitions says what is missing", async () => {
  await contractFile({ charges: () => [] }, async (file) => {
    assert.deepEqual(file.missing, ["Lançar as mensalidades deste contrato no Financeiro"]);
    await assert.rejects(file.text(), /mensalidades/u);
  });
});
