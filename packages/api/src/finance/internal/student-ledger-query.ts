import { Prisma } from "@lazuli/db/prisma";
import type { LedgerCharge, StudentLedger } from "@lazuli/validators";
import type { SettlementItem } from "./settlement-data.js";
import type { FinanceDatabase } from "./shared.js";

type Details = StudentLedger["details"];
type Payer = { id: string; name: string };
export type RegistrationRow = {
  id: string;
  startsOn: string | null;
  endsOn: string | null;
  endedOn: string | null;
  createdOn: string;
  risk: boolean;
};
export type ContractRow = {
  id: string;
  registrationId: string | null;
  startsOn: string | null;
  endsOn: string | null;
  endedOn: string | null;
  createdOn: string;
  monthlyCents: number | null;
  interestPct: number | null;
  punctualityPct: number | null;
  lateFeeCents: number | null;
  discountCents: number | null;
  payer: Payer;
  signedOn: string | null;
  signatureVersion: number;
  scholarshipPct: number;
  scholarshipAgreement: string | null;
};
export type StayRow = {
  id: string;
  classId: string;
  name: string;
  from: string;
  to: string | null;
  /** Last day of the class's Period, for a stay without an exit. */
  periodEnd: string;
  registrationIds: string[];
};
export type AdjustmentRow = Pick<SettlementItem["adjustments"][number], "type" | "role"> & {
  /** The receipt it came with; null when staff made it on the charge itself. */
  receiptId: string | null;
  chargeOnly: boolean;
  cents: number;
};
export type ChargeRow = {
  id: string;
  kind: LedgerCharge["kind"];
  registrationId: string | null;
  contractId: string | null;
  description: string | null;
  due: string;
  cents: number;
  recordedLate: boolean;
  waived: boolean;
  canceled: boolean;
  agreedTerms: string | null;
  adjustments: AdjustmentRow[];
  receipts: (LedgerCharge["receipts"][number] & { payment: Details["payments"][string] })[];
  agreements: Omit<Details["agreements"][number], "chargeId">[];
};
export type LedgerRows = {
  registrations: RegistrationRow[];
  contracts: ContractRow[];
  stays: StayRow[];
  charges: ChargeRow[];
  renegotiations: (Omit<Details["renegotiations"][number], "enrollmentId"> & {
    contractId: string;
  })[];
  /** Of the newest charge without a contract. */
  lastPayer: Payer | null;
  classes: { id: string; name: string }[];
  methods: { code: string; name: string }[];
};

/**
 * Everything the student's finance page needs, in one trip to the database. The parts of a charge
 * are found by their indexes on the installment, so the cost follows the student and not the school.
 */
const ledgerSql = (input: { studentId: string | Prisma.Sql; today: string }): Prisma.Sql =>
  Prisma.sql`
    with contract as (
      select * from "Contract" where student_id = ${input.studentId}::uuid and deleted_at is null
    ), registration as (
      select * from registrations where student_id = ${input.studentId}::uuid and deleted_at is null
    ), own_order as (
      select id from "Order"
      where contract_id in (select id from contract) and deleted_at is null
      union
      select beneficiary.order_id from "OrderBeneficiary" beneficiary
      join "Order" "order" on "order".id = beneficiary.order_id and "order".deleted_at is null
      left join "Contract" agreed on agreed.id = "order".contract_id
      where beneficiary.student_id = ${input.studentId}::uuid and beneficiary.deleted_at is null
        and agreed.deleted_at is null
    )
    select json_build_object(
      'registrations', (select coalesce(json_agg(json_build_object(
        'id', id, 'startsOn', starts_on, 'endsOn', ends_on, 'endedOn', ended_on, 'risk', risk,
        'createdOn', (created_at at time zone 'America/Sao_Paulo')::date
      ) order by id), '[]') from registration),
      'contracts', (select coalesce(json_agg(json_build_object(
        'id', id,
        'registrationId', (select id from registration where id = contract.registration_id),
        'startsOn', starts_on,
        'endsOn', ends_on,
        'endedOn', (terminated_at at time zone 'America/Sao_Paulo')::date,
        'createdOn', (created_at at time zone 'America/Sao_Paulo')::date,
        'monthlyCents', monthly_amount_cents,
        'interestPct', interest_rate_pct_monthly,
        'punctualityPct', punctuality_discount_pct,
        'lateFeeCents', fixed_late_fee_cents,
        'discountCents', fixed_discount_cents,
        'payer', (select json_build_object('id', payer.id, 'name', payer.name)
          from "Payer" payer where payer.id = contract.payer_id),
        'signedOn', signed_on,
        'signatureVersion', signature_version,
        'scholarshipPct', scholarship_pct,
        'scholarshipAgreement', scholarship_agreement
      ) order by id), '[]') from contract),
      'stays', (select coalesce(json_agg(json_build_object(
        'id', stay.id,
        'classId', class.id,
        'name', class.portal_class_name,
        'from', stay.entry_date,
        'to', stay.exit_date,
        'periodEnd', greatest(period.end_date, stay.entry_date),
        'registrationIds', (select coalesce(json_agg(link.registration_id order by link.registration_id), '[]')
          from registration_enrollments link where link.enrollment_id = stay.id
            and link.registration_id in (select id from registration))
      ) order by stay.entry_date, stay.id), '[]')
        from "Enrollment" stay
        join "Class" class on class.id = stay.class_id and class.deleted_at is null
        join "Semester" period on period.id = class.semester_id
        where stay.student_id = ${input.studentId}::uuid and stay.deleted_at is null),
      'charges', (select coalesce(json_agg(json_build_object(
        'id', installment.id,
        'kind', "order".kind,
        'registrationId', (select id from registration where id = "order".registration_id),
        'contractId', "order".contract_id,
        'description', coalesce(installment.description, "order".description, material.name),
        'due', installment.due_date,
        'cents', installment.amount_cents,
        'recordedLate', installment.recorded_late,
        'waived', installment.waived_at is not null,
        'canceled', "order".cancelled_at is not null,
        'agreedTerms', installment.agreed_terms::text,
        'adjustments', (select coalesce(json_agg(json_build_object(
          'type', entry.type,
          'role', entry.role,
          'receiptId', entry.payment_allocation_id,
          'chargeOnly', entry.charge_only,
          'cents', entry.amount_cents
        ) order by entry.id), '[]') from "InstallmentAdjustment" entry
          where entry.installment_id = installment.id and entry.deleted_at is null),
        'receipts', (select coalesce(json_agg(json_build_object(
          'id', receipt.id, 'on', receipt.date, 'cents', receipt.net, 'method', receipt.method,
          'payment', json_build_object(
            'id', receipt.payment_id,
            'thirdPartyName', receipt.third_party_name,
            'cardFeeCents', receipt.card_fee_cents,
            'proofs', (select coalesce(json_agg(json_build_object(
              'id', proof.id, 'fileName', proof.file_name, 'contentType', proof.content_type
            ) order by proof.created_at, proof.id), '[]') from payment_proofs proof
              where proof.payment_entry_id = receipt.payment_id and proof.deleted_at is null)
          )
        ) order by receipt.date, receipt.created_at, receipt.id), '[]') from (
          select allocation.id, payment.date, payment.method, payment.created_at,
            payment.id as payment_id, payment.third_party_name, payment.card_fee_cents,
            allocation.amount_cents - coalesce((
              select sum(line.amount_cents) from payment_reversal_allocations line
              join payment_reversals reversal on reversal.id = line.payment_reversal_id
              where line.payment_allocation_id = allocation.id
                and line.deleted_at is null and reversal.deleted_at is null
            ), 0) as net
          from "PaymentAllocation" allocation
          join "PaymentEntry" payment on payment.id = allocation.payment_entry_id
          where allocation.installment_id = installment.id
            and allocation.deleted_at is null and payment.deleted_at is null
        ) receipt where receipt.net > 0),
        'agreements', (select coalesce(json_agg(json_build_object(
          'id', agreement.id,
          'on', agreement.effective_date,
          'previousDue', agreement.previous_due_date,
          'newDue', agreement.new_due_date,
          'reductionCents', agreement.reduction_cents,
          'reason', agreement.reason,
          'actorName', agreement.actor_name,
          'undone', agreement.deleted_at is not null
        ) order by agreement.created_at desc, agreement.id), '[]')
          from "InstallmentAgreement" agreement where agreement.installment_id = installment.id)
      ) order by installment.due_date, installment.id), '[]')
        from own_order
        join "Order" "order" on "order".id = own_order.id
        join "Installment" installment on installment.order_id = "order".id
          and installment.deleted_at is null
        left join "MaterialOrder" material on material.order_id = "order".id),
      'renegotiations', (select coalesce(json_agg(json_build_object(
        'id', id,
        'contractId', contract_id,
        'on', effective_date,
        'newAmountCents', new_amount_cents,
        'installmentCount', installment_count,
        'reason', reason,
        'actorName', actor_name
      ) order by created_at desc, id), '[]') from "ContractRenegotiation"
        where contract_id in (select id from contract) and deleted_at is null),
      'lastPayer', (select json_build_object('id', payer.id, 'name', payer.name)
        from own_order join "Order" "order" on "order".id = own_order.id
        join "Payer" payer on payer.id = "order".payer_id and payer.deleted_at is null
        order by "order".created_at desc, "order".id limit 1),
      'classes', (select coalesce(json_agg(json_build_object(
        'id', class.id, 'name', class.portal_class_name
      ) order by class.portal_class_name, class.id), '[]')
        from "Class" class
        join "Semester" period on period.id = class.semester_id
        where class.deleted_at is null and class.status = 'ACTIVE'
          and period.end_date >= ${input.today}::date),
      'methods', (select coalesce(json_agg(json_build_object(
        'code', code, 'name', name
      ) order by sort_order, name), '[]') from payment_methods where active and deleted_at is null)
    ) as ledger
    from "Student" where id = ${input.studentId}::uuid and deleted_at is null
  `;

export async function loadLedgerRows(
  database: Pick<FinanceDatabase, "$queryRaw">,
  input: { studentId: string; today: string },
): Promise<LedgerRows | null> {
  const [row] = await database.$queryRaw<{ ledger: LedgerRows }[]>(ledgerSql(input));
  return row?.ledger ?? null;
}

/** The same reading for the students a list shows, still in one trip. */
export async function loadLedgerRowsOf(
  database: Pick<FinanceDatabase, "$queryRaw">,
  { studentIds, today }: { studentIds: readonly string[]; today: string },
): Promise<{ studentId: string; ledger: LedgerRows }[]> {
  if (studentIds.length === 0) return [];
  return database.$queryRaw`
    select student.id as "studentId", own.ledger from "Student" student
    cross join lateral (${ledgerSql({ studentId: Prisma.sql`student.id`, today })}) own
    where student.id = any(${studentIds}::uuid[])
  `;
}
