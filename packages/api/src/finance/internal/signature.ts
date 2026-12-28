import type { SignedPlanNow } from "@lazuli/validators";
import type { TransactionClient } from "@lazuli/db";
import { Prisma } from "@lazuli/db/prisma";
import { TRPCError } from "@trpc/server";
const DATE_LENGTH = 10;
type Signature = {
  version: number;
  state: "signed" | "unknown";
  date: string | null;
  recordedBy: { id: string; name: string } | null;
  reason: string | null;
  signedPlan: SignedPlanNow;
};

/** Of a signed contract: what was signed when the plan is another by now, or that nobody kept it. */
export const signedPlanSql = (contract: Prisma.Sql): Prisma.Sql => Prisma.sql`
  case when ${contract}.signed_on is not null and ${contract}.terminated_at is null
    and ${contract}.signed_plan is null
  then to_json('unknown'::text)
  when ${contract}.signed_on is not null and ${contract}.terminated_at is null
    and ${contract}.signed_plan <> contract_plan(${contract}.id)
  then json_build_object(
    'count', jsonb_array_length(${contract}.signed_plan->'installments'),
    -- What the document adds up to: each installment less the fixed discount.
    'totalCents', (select coalesce(sum(greatest((line.value->>'cents')::int
        - coalesce((${contract}.signed_plan->>'discountCents')::int, 0), 0)), 0)::int
      from jsonb_array_elements(${contract}.signed_plan->'installments') line),
    'endsOn', ${contract}.signed_plan->>'endsOn'
  ) end`;

/** By contract, only the ones that changed after they were signed. */
export async function signedPlans(
  db: Pick<TransactionClient, "$queryRaw">,
  contractIds: string[],
): Promise<Map<string, NonNullable<SignedPlanNow>>> {
  if (contractIds.length === 0) return new Map();
  const rows = await db.$queryRaw<{ id: string; plan: SignedPlanNow }[]>`
    select contract.id, ${signedPlanSql(Prisma.raw("contract"))} as plan
    from "Contract" contract
    where contract.id = any(${contractIds}::uuid[]) and contract.signed_on is not null`;
  return new Map(rows.flatMap(({ id, plan }) => (plan ? [[id, plan] as const] : [])));
}
export const signatureSelect = {
  signedOn: true,
  signatureVersion: true,
  signatureRecordedBy: { select: { id: true, name: true } },
} as const;

export function contractSignature(
  row: {
    signedOn: Date | null;
    signatureVersion: number;
    signatureRecordedBy: { id: string; name: string } | null;
  },
  signedPlan: SignedPlanNow = null,
): Signature {
  return {
    version: row.signatureVersion,
    state: row.signedOn ? ("signed" as const) : ("unknown" as const),
    date: row.signedOn?.toISOString().slice(0, DATE_LENGTH) ?? null,
    recordedBy: row.signatureRecordedBy,
    reason: row.signedOn ? null : "Assinatura sem informação",
    signedPlan,
  };
}

export async function saveSignature(
  db: TransactionClient,
  {
    contractId,
    signedOn,
    version,
    actorId,
    today,
  }: {
    contractId: string;
    signedOn: string | null;
    version: number;
    actorId: string;
    today: string;
  },
): Promise<Signature> {
  // Undoing forgets who signed when, not what the plan was: it is there if the same one comes back.
  if (!signedOn)
    await db.$executeRaw`
      update "Contract" set undone_signature = case when signed_plan is not null then
        jsonb_build_object('signedOn', signed_on, 'plan', signed_plan, 'current', contract_plan(id)) end
      where id = ${contractId}::uuid and signed_on is not null and signature_version = ${version}`;
  const result = await db.contract.updateMany({
    where: {
      id: contractId,
      deletedAt: null,
      signatureVersion: version,
      signedOn: signedOn ? null : { not: null },
    },
    data: {
      signedOn: signedOn ? new Date(signedOn) : null,
      signatureRecordedById: signedOn ? actorId : null,
      signatureVersion: { increment: 1 },
    },
  });
  if (!result.count)
    throw new TRPCError({
      code: "CONFLICT",
      message: "Confira o registro de assinatura e atualize o contrato.",
    });
  // An old signature recorded today cannot take a plan that changed in between for the signed one,
  // unless it is the one just undone, of the same day and with nothing changed since. One of today
  // is of the plan as it is now, whatever changed earlier in the day.
  await (signedOn
    ? db.$executeRaw`
        update "Contract" set undone_signature = null, signed_plan = case
          when undone_signature->>'signedOn' = signed_on::text
            and undone_signature->'current' = contract_plan(id) then undone_signature->'plan'
          when signed_on = ${today}::date or not contract_changed_since(id, signed_on)
            then contract_plan(id) end
        where id = ${contractId}::uuid`
    : db.contract.update({ where: { id: contractId }, data: { signedPlan: Prisma.DbNull } }));
  const plans = await signedPlans(db, [contractId]);
  return contractSignature(
    await db.contract.findUniqueOrThrow({
      where: { id: contractId },
      select: signatureSelect,
    }),
    plans.get(contractId),
  );
}
