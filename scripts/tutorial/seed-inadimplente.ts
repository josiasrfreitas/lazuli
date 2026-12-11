/**
 * Capítulo 7 (financeiro): um colega fictício da Sofia com mensalidades vencidas e juros, para a
 * tratativa financeira ser feita de verdade na gravação.
 *
 *   node --import tsx scripts/tutorial/seed-inadimplente.ts
 *
 * Requer `seed-equipe.ts` e `seed-turma-historia.ts` (o aluno Bruno Teixeira Lago). Cria pela API
 * financeira um contrato de seis mensalidades a partir de agosto, pago pelo pai, e registra só as
 * duas primeiras. As de outubro, novembro e dezembro ficam em aberto: os juros (taxa mensal das
 * configurações financeiras, pró-rata por dia) são calculados pela tela no dia em que ela abre.
 * Não cria acordo nem pagamento depois de hoje. Reexecutável: se o aluno já tem contrato, só
 * informa a situação.
 */
import { randomUUID } from "node:crypto";
import type { TransactionClient } from "../../packages/db/src/client.js";
import { finance } from "../../packages/api/src/finance/index.js";
import { readMaterialPrice } from "../../packages/api/src/finance/internal/settings.js";
import { stagingDatabase, TUTORIAL_ADMIN } from "./staging-guard.js";

const STUDENT = "Bruno Teixeira Lago";
const PAYER = "Marcos Teixeira Lago";
const MONTHLY_CENTS = 38_000;
const PAID_INSTALLMENTS = 2;

const database = stagingDatabase();
const now = new Date();
const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(now);
const iso = (value: Date): string => value.toISOString().slice(0, 10);

try {
  const admin = await database.user.findUniqueOrThrow({ where: { email: TUTORIAL_ADMIN.email } });
  const student = await database.student.findFirstOrThrow({
    where: { fullName: STUDENT, deletedAt: null },
    include: { enrollments: { where: { deletedAt: null }, include: { class: true } } },
  });
  const story = student.enrollments.find((row) => row.class.portalClassName.startsWith("T1-SEX"));
  if (!story)
    throw new Error(
      "Rode antes seed-turma-historia.ts: o aluno precisa estar na turma da história.",
    );
  const existing = await database.contract.findFirst({ where: { studentId: student.id } });
  if (!existing) {
    const stage = await database.stage.findFirstOrThrow({
      where: { internalCode: "T1", deletedAt: null, track: { name: "Adultos / English Main" } },
    });
    const prices = (await readMaterialPrice(database as never))?.adult;
    if (!prices) throw new Error("Configurações financeiras ausentes.");
    await database.$transaction(
      async (tx) => {
        const api = finance(tx as never, admin.id);
        const payer = await tx.payer.create({ data: { name: PAYER } });
        const contract = await api.createMonthlyContract({
          studentId: student.id,
          payerId: payer.id,
          durationMonths: 6,
          monthlyAmountCents: MONTHLY_CENTS,
          commandId: randomUUID(),
          agreedOn: "2026-08-03",
          startsOn: "2026-08-07",
          firstDueDate: "2026-08-10",
          books: [
            {
              stageId: stage.id,
              acquisitionSemester: null,
              acquisition: {
                stageIds: [stage.id],
                category: "ADULT" as const,
                payment: "CASH" as const,
                installmentCount: 1,
                quoteVersion: prices.version,
                expectedTotalCents: prices.cashCents,
                receivedMethod: "PIX" as const,
              },
            },
          ],
        });
        await payFirst(tx, api, { contractId: contract.id, payerId: payer.id });
      },
      { timeout: 60_000 },
    );
  }
  const open = await database.installment.findMany({
    where: {
      order: { kind: "TUITION", contract: { studentId: student.id } },
      dueDate: { lt: new Date(`${today}T00:00:00Z`) },
      deletedAt: null,
      allocations: { none: {} },
    },
    orderBy: { dueDate: "asc" },
    select: { dueDate: true, amountCents: true },
  });
  console.log(
    JSON.stringify({
      student: STUDENT,
      payer: PAYER,
      class: story.class.portalClassName,
      contractExisted: Boolean(existing),
      overdue: open.map((row) => ({ due: iso(row.dueDate), cents: row.amountCents })),
    }),
  );
} finally {
  await database.$disconnect();
}

async function payFirst(
  tx: TransactionClient,
  api: ReturnType<typeof finance>,
  input: { contractId: string; payerId: string },
): Promise<void> {
  const installments = await tx.installment.findMany({
    where: { order: { contractId: input.contractId, kind: "TUITION" } },
    orderBy: { sequenceNumber: "asc" },
    take: PAID_INSTALLMENTS,
  });
  for (const installment of installments) {
    const [preview] = await api.previewPayments(
      { date: iso(installment.dueDate), items: [{ installmentId: installment.id }] },
      new Date(`${iso(installment.dueDate)}T12:00:00.000Z`),
    );
    if (!preview?.line) throw new Error(preview?.error ?? "Parcela sem cotação.");
    const amountCents = preview.line.quote.settlementCents;
    await api.registerPayment({
      commandId: randomUUID(),
      payerId: input.payerId,
      date: installment.dueDate,
      amountCents,
      method: "PIX",
      allocations: [{ installmentId: installment.id, amountCents }],
    });
  }
}
