import type { ContinuitySaveInput } from "@lazuli/validators";
import { recordActivity } from "../activity/record.js";
import { finance } from "../finance/index.js";
import { assertCapability } from "../trpc/rbac.js";
import { notFound } from "../trpc/errors.js";
import type { ContinuityContext } from "./data.js";
import { lockContinuity, moveStudent, type MoveResult } from "./move.js";
import { confirmProposals } from "./formation-proposal.js";

export type ContinuityResult = {
  move: MoveResult | null;
  contractId: string | null;
  materialOrders: number;
};

const MOVE_DESCRIPTIONS = {
  ADVANCE: "Subiu de estágio",
  REPEAT: "Repete o estágio",
  TRANSFER: "Só mudou de turma",
} as const;

/** Class, contract and books of one conversation, in the caller's transaction: all or nothing. */
export async function saveContinuity(
  context: ContinuityContext,
  input: ContinuitySaveInput,
): Promise<ContinuityResult> {
  const { database, staffUser } = context;
  if (input.contract ?? input.materials?.length)
    assertCapability(staffUser, "contracts-receivables");
  const student = await database.student.findFirst({
    where: { id: input.studentId, deletedAt: null },
    select: { id: true, fullName: true },
  });
  if (!student) throw notFound("Aluno não encontrado.");
  const move = input.move
    ? await moveStudent(context, { studentId: student.id, move: input.move })
    : null;
  if (!move) await lockContinuity(context, { studentId: student.id });
  if (move && input.move)
    await recordActivity(database, {
      context,
      action: "continuity.move",
      details: {
        subject: { type: "student", id: student.id, name: student.fullName },
        description: `${MOVE_DESCRIPTIONS[input.move.kind]}: ${move.className}, ${move.stage}, a partir de ${move.effectiveDate.split("-").toReversed().join("/")}.`,
        ...(move.entryActionId
          ? { deduplicationKey: `continuity.move:${move.entryActionId}` }
          : {}),
      },
    });
  const contractId = await saveContract(context, { input, student });
  return { move, contractId, materialOrders: await saveMaterials(context, { input, student }) };
}

type Part = { input: ContinuitySaveInput; student: { id: string; fullName: string } };

async function saveContract(
  context: ContinuityContext,
  { input, student }: Part,
): Promise<string | null> {
  if (!input.contract) return null;
  const { database, staffUser } = context;
  const contract = await finance(database, staffUser.id).createMonthlyContract(input.contract);
  await recordActivity(database, {
    context,
    action: "finance.createMonthlyContract",
    details: {
      subject: { type: "contract", id: contract.id, name: student.fullName },
      deduplicationKey: `finance.contract:${contract.id}`,
    },
  });
  const { startsOn, endsOn } = await database.contract.findUniqueOrThrow({
    where: { id: contract.id },
    select: { startsOn: true, endsOn: true },
  });
  if (startsOn && endsOn)
    await confirmProposals(context, {
      studentId: student.id,
      startsOn: startsOn.toISOString(),
      endsOn: endsOn.toISOString(),
    });
  return contract.id;
}

async function saveMaterials(
  context: ContinuityContext,
  { input, student }: Part,
): Promise<number> {
  const { database, staffUser } = context;
  const lines = input.materials ?? [];
  for (const line of lines) {
    // A sale may stand without a contract elsewhere; an absent id here would match any of them.
    const { contractId } = line;
    const owned =
      contractId &&
      (await database.contract.count({
        where: { id: contractId, studentId: student.id, deletedAt: null },
      }));
    if (!owned) throw notFound("O contrato deste material não é do aluno.");
    const order = await finance(database, staffUser.id).addContractMaterial(line);
    await recordActivity(database, {
      context,
      action: "finance.createOrder",
      details: {
        subject: { type: "receivable", id: order.orderId, name: student.fullName },
        description: "Material do próximo estágio vinculado ao contrato.",
        deduplicationKey: `finance.createOrder:${order.orderId}`,
      },
    });
  }
  return lines.length;
}
