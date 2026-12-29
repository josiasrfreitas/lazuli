import { Prisma } from "@lazuli/db/prisma";
import { KEEP_PLAN } from "@lazuli/db/kept-plan";
import { REGISTRATION_FACTS, SEMESTERS } from "@lazuli/db/registration-sync";
import type { RegistrationFacts } from "@lazuli/domain/registration-links";
import type { LedgerCharge, SignedPlanNow, StudentLedger } from "@lazuli/validators";
import { leftoverSql, matchesImportSql } from "./canceled-leftovers.js";
import type { SettlementItem } from "./settlement-data.js";
import type { FinanceDatabase } from "./shared.js";
import { signedPlanSql } from "./signature.js";

type Details = StudentLedger["details"];
type Payer = { id: string; name: string };
export type RegistrationRow = {
  id: string;
  startsOn: string | null;
  endsOn: string | null;
  endsOfDay: number | null;
  endedOn: string | null;
  createdOn: string;
  risk: boolean;
  /** Names, oldest first. */
  semesters: string[];
};
export type ContractRow = {
  id: string;
  registrationId: string | null;
  startsOn: string | null;
  endsOn: string | null;
  endsOfDay: number | null;
  endedOn: string | null;
  endedAt: string | null;
  termination: Prisma.JsonValue;
  createdOn: string;
  monthlyCents: number | null;
  byTotal: boolean;
  interestPct: number | null;
  punctualityPct: number | null;
  lateFeeCents: number | null;
  discountCents: number | null;
  payer: Payer;
  signedOn: string | null;
  signatureVersion: number;
  signedPlan: SignedPlanNow;
  scholarshipPct: number;
  scholarshipAgreement: string | null;
};
export type StayRow = {
  id: string;
  classId: string;
  name: string;
  from: string;
  to: string | null;
  semesterId: string;
  /** Last day of the class's Period, for a stay without an exit. */
  periodEnd: string;
  registrationIds: string[];
  /** Only while the student is in it or set to start it. */
  open: StudentLedger["details"]["openStays"][string] | null;
};
export type AdjustmentRow = Pick<SettlementItem["adjustments"][number], "type" | "role"> & {
  /** The receipt it came with; null when staff made it on the charge itself. */
  receiptId: string | null;
  chargeOnly: boolean;
  /** Written by the import to match the money received: it goes when that money does. */
  imported: boolean;
  /** The day it counts from. */
  on: string;
  cents: number;
};
type ReceiptRow = Omit<LedgerCharge["receipts"][number], "uncounted"> & {
  uncounted: number;
  /** The allocation to the charge itself; null when all of it went somewhere else. */
  ownId: string | null;
  /** The part that settled the charge; the rest was above what was due. */
  own: number;
  payment: Omit<Details["payments"][string], "registeredIn">;
};
/** Money above what was due and with no charge to take it. */
type HoldingRow = {
  from: string;
  registrationId: string | null;
  contractId: string | null;
  cents: number;
};
export type ChargeRow = {
  id: string;
  orderId: string;
  /** Its number in the order. */
  sequence: number;
  kind: LedgerCharge["kind"];
  registrationId: string | null;
  contractId: string | null;
  description: string | null;
  due: string;
  ofDay: number | null;
  cents: number;
  recordedLate: boolean;
  bookKept: boolean;
  /** Only without a contract. */
  payer: Payer | null;
  waived: boolean;
  canceled: boolean;
  agreedTerms: string | null;
  adjustments: AdjustmentRow[];
  receipts: ReceiptRow[];
  credits: LedgerCharge["credits"];
  planned: Details["planned"][string] | null;
  agreements: Omit<Details["agreements"][number], "chargeId">[];
};
export type LedgerRows = {
  status: Details["status"];
  /** What the linking is worked out from, by the same function that writes it. */
  linking: RegistrationFacts;
  registrations: RegistrationRow[];
  contracts: ContractRow[];
  stays: StayRow[];
  charges: ChargeRow[];
  holdings: HoldingRow[];
  changes: StudentLedger["changes"];
  statusChanges: {
    id: string;
    undone: boolean;
    before: Details["status"];
    after: Details["status"];
  }[];
  /** The order each written enrollment was left in, oldest first. */
  orders: { enrollmentId: string; ids: string[] }[];
  /** Receipts of these charges that were entered on the page of another student. */
  registeredElsewhere: { receiptId: string; studentId: string; studentName: string }[];
  renegotiations: (Omit<Details["renegotiations"][number], "enrollmentId"> & {
    contractId: string;
  })[];
  contractEdits: Omit<NonNullable<Details["contractEdits"]>[number], "enrollmentId">[];
  soldBooks: Details["soldBooks"];
  /** Of the newest charge without a contract. */
  lastPayer: Payer | null;
  classes: StudentLedger["classes"];
  semesters: StudentLedger["semesters"];
  methods: StudentLedger["methods"];
  cardRates: { byTimes: Prisma.JsonValue; pct: number } | null;
};

/** Recorded without saying how the money came in. */
export const NO_METHOD = "NOT_INFORMED";

/** One student by id, or by the column of a query over several. */
type Reader = {
  studentId: string | Prisma.Sql;
  today: string;
  /** Only these charges, for who needs nothing of the others; all of them when left out. */
  chargeIds?: readonly string[] | undefined;
};

/** Marks what this page agreed; any other negotiation was made on another screen. */
export const LEDGER_AGREEMENT = "student-ledger";

/** Only students who share a payer can be received together, so only their changes are read. */
const elsewhereJson = (input: Pick<Reader, "studentId">): Prisma.Sql => Prisma.sql`
      'registeredElsewhere', (select coalesce(json_agg(json_build_object(
        'receiptId', receipt.value->>'id', 'studentId', other.id, 'studentName', other.full_name
      ) order by change.position), '[]')
        from student_ledger_changes change
        join "Student" other on other.id = change.student_id
        cross join lateral jsonb_array_elements(change.others) shared
        cross join lateral jsonb_array_elements(shared.value->'after'->'receipts') receipt
        where not change.undone
          and change.student_id <> ${input.studentId}::uuid
          and change.student_id in (
            select student_id from "Contract" where payer_id in (select payer_id from own_payer)
            union
            select beneficiary.student_id from "OrderBeneficiary" beneficiary
            join "Order" "order" on "order".id = beneficiary.order_id
            where "order".payer_id in (select payer_id from own_payer)
          )
          and (shared.value->>'studentId')::uuid = ${input.studentId}::uuid
          and not exists (
            select 1 from jsonb_array_elements(shared.value->'before'->'receipts') known
            where known.value->>'id' = receipt.value->>'id'
          ))
`;

/** The rows of the student that the rest is found by. */
const ownRows = (input: Pick<Reader, "studentId">): Prisma.Sql => Prisma.sql`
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
    ), own_payer as (
      select payer_id from contract
      union
      select payer_id from "Order" where id in (select id from own_order) and payer_id is not null
    ), standing as materialized (
      select allocation.id, allocation.payment_entry_id, allocation.installment_id,
        allocation.receipt_id, allocation.credit_from_id,
        coalesce(allocation.credit_from_id, allocation.installment_id) as source_id,
        allocation.amount_cents - coalesce(sum(line.amount_cents), 0) as net,
        coalesce(sum(line.amount_cents) filter (where line.left_out), 0) as left_out
      from "Installment" installment
      join "PaymentAllocation" allocation on allocation.installment_id = installment.id
        and allocation.deleted_at is null
      join "PaymentEntry" payment on payment.id = allocation.payment_entry_id
        and payment.deleted_at is null
      left join (
        payment_reversal_allocations line
        join payment_reversals reversal on reversal.id = line.payment_reversal_id
          and reversal.deleted_at is null
      ) on line.payment_allocation_id = allocation.id and line.deleted_at is null
      where installment.order_id in (select id from own_order)
      group by allocation.id
      -- One given back in full stays, for its date and for the late fee it had.
      having allocation.amount_cents
        > coalesce(sum(line.amount_cents) filter (where reversal.kind = 'CANCELLATION'), 0)
    )
`;

const agreementsJson = (): Prisma.Sql => Prisma.sql`
      'registrations', (select coalesce(json_agg(json_build_object(
        'id', id, 'startsOn', starts_on, 'endsOn', ends_on, 'endsOfDay', ends_of_day,
        'endedOn', ended_on, 'risk', risk,
        'semesters', (select coalesce(json_agg(period.name order by period.start_date), '[]')
          from registration_semesters link join "Semester" period on period.id = link.semester_id
          where link.registration_id = registration.id),
        'createdOn', (created_at at time zone 'America/Sao_Paulo')::date
      ) order by id), '[]') from registration),
      'contracts', (select coalesce(json_agg(json_build_object(
        'id', id,
        'registrationId', (select id from registration where id = contract.registration_id),
        'startsOn', starts_on,
        'endsOn', ends_on,
        'endsOfDay', ends_of_day,
        'endedOn', (terminated_at at time zone 'America/Sao_Paulo')::date,
        'endedAt', to_char(terminated_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
        'termination', termination_snapshot,
        'createdOn', (created_at at time zone 'America/Sao_Paulo')::date,
        'monthlyCents', monthly_amount_cents,
        'byTotal', priced_by_total,
        'interestPct', interest_rate_pct_monthly,
        'punctualityPct', punctuality_discount_pct,
        'lateFeeCents', fixed_late_fee_cents,
        'discountCents', fixed_discount_cents,
        'payer', (select json_build_object('id', payer.id, 'name', payer.name)
          from "Payer" payer where payer.id = contract.payer_id),
        'signedOn', signed_on,
        'signatureVersion', signature_version,
        'signedPlan', ${signedPlanSql(Prisma.raw("contract"))},
        'scholarshipPct', scholarship_pct,
        'scholarshipAgreement', scholarship_agreement
      ) order by id), '[]') from contract)
`;

/** The day after the last class attended is the first one the student can be out of it. */
const openStayJson = (input: Pick<Reader, "today">): Prisma.Sql => Prisma.sql`
        case when stay.exit_date is null or stay.exit_date > ${input.today}::date then
          json_build_object(
            'leavesFrom', least(
              greatest(
                stay.entry_date,
                attended.last_date + 1,
                (select max(start_date) from "PedagogicalProgress" progress
                  where progress.enrollment_id = stay.id and progress.deleted_at is null
                    and (progress.end_date is null or progress.end_date = stay.exit_date))
              ),
              greatest(stay.entry_date, ${input.today}::date)
            ),
            'scheduled', stay.entry_date > ${input.today}::date,
            'attended', attended.last_date is not null,
            'entries', (select coalesce(json_agg(entry.enrollment_id order by entry.enrollment_id), '[]')
              from "EnrollmentAction" entry
              join "Enrollment" target on target.id = entry.enrollment_id
                and target.deleted_at is null and target.exit_date is null
              where entry.source_enrollment_id = stay.id and entry.status = 'SCHEDULED'
                and entry.kind in ('ENTRY', 'RETURN') and entry.deleted_at is null)
          ) end
`;

const staysJson = (input: Reader): Prisma.Sql => Prisma.sql`
      'stays', (select coalesce(json_agg(json_build_object(
        'id', stay.id,
        'classId', class.id,
        'name', class.portal_class_name,
        'from', stay.entry_date,
        'to', stay.exit_date,
        'semesterId', period.id,
        'periodEnd', greatest(period.end_date, stay.entry_date),
        'registrationIds', (select coalesce(json_agg(link.registration_id order by link.registration_id), '[]')
          from registration_enrollments link where link.enrollment_id = stay.id
            and link.registration_id in (select id from registration)),
        'open', ${openStayJson(input)}
      ) order by stay.entry_date, stay.id), '[]')
        from "Enrollment" stay
        join "Class" class on class.id = stay.class_id and class.deleted_at is null
        join "Semester" period on period.id = class.semester_id
        cross join lateral (
          select max(session.date) as last_date from "Attendance" attendance
          join "ClassSession" session on session.id = attendance.class_session_id
            and session.deleted_at is null
          where attendance.enrollment_id = stay.id and attendance.deleted_at is null
            and attendance.status = 'PRESENT'
        ) attended
        where stay.student_id = ${input.studentId}::uuid and stay.deleted_at is null)
`;

const receiptsJson = Prisma.sql`
        'receipts', (select coalesce(json_agg(json_build_object(
          'id', receipt.id, 'on', receipt.date, 'cents', receipt.net,
          'method', nullif(receipt.method, ${NO_METHOD}), 'ownId', receipt.own_id, 'own', receipt.own,
          'uncounted', receipt.all_left_out,
          'payment', json_build_object(
            'id', receipt.payment_id,
            'thirdPartyName', receipt.third_party_name,
            'payerName', receipt.payer_name,
            'registeredBy', receipt.registered_by,
            'registeredOn', (receipt.created_at at time zone 'America/Sao_Paulo')::date,
            'cardFeeCents', receipt.card_fee_cents,
            'shared', exists (
              select 1 from "PaymentAllocation" part
              join "PaymentEntry" entry on entry.id = part.payment_entry_id
                and entry.deleted_at is null
              where part.deleted_at is null
                and coalesce(part.credit_from_id, part.installment_id) <> installment.id
                and (entry.id in (receipt.payment_id, receipt.group_id)
                  or entry.group_id = receipt.group_id)
            ),
            'returned', (select coalesce(json_agg(json_build_object(
              'id', back.id, 'on', back.occurred_on, 'cents', back.cents,
              'method', back.refund_method, 'reference', back.refund_reference,
              'reason', back.reason,
              'proofs', (select coalesce(json_agg(json_build_object(
                'id', proof.id, 'fileName', proof.file_name
              ) order by proof.created_at, proof.id), '[]') from payment_reversal_proofs proof
                where proof.payment_reversal_id = back.id and proof.deleted_at is null)
            ) order by back.occurred_on, back.created_at, back.id), '[]') from (
              select reversal.id, reversal.occurred_on, reversal.created_at, reversal.reason,
                reversal.refund_reference,
                nullif(reversal.refund_method, ${NO_METHOD}) as refund_method,
                sum(line.amount_cents)::int as cents
              from standing given
              join payment_reversal_allocations line on line.payment_allocation_id = given.id
                and line.deleted_at is null
              join payment_reversals reversal on reversal.id = line.payment_reversal_id
                and reversal.deleted_at is null and reversal.kind = 'REFUND'
              where given.source_id = installment.id
                and given.payment_entry_id = receipt.payment_id
              group by reversal.id
            ) back),
            'proofs', (select coalesce(json_agg(json_build_object(
              'id', proof.id, 'fileName', proof.file_name, 'contentType', proof.content_type
            ) order by proof.created_at, proof.id), '[]') from payment_proofs proof
              where proof.deleted_at is null and proof.payment_entry_id in (
                select id from "PaymentEntry" where id = receipt.group_id or group_id = receipt.group_id
              ))
          )
        ) order by receipt.date, receipt.created_at, receipt.id), '[]') from (
        select found.*, row_number() over (
          partition by found.id order by found.net desc, found.created_at desc
        ) as place,
        -- Entered again, a receipt keeps on its first payment what was given back of it.
        sum(found.left_out) over (partition by found.id)::int as all_left_out from (
          select coalesce(
              min(allocation.receipt_id::text),
              min(allocation.id::text) filter (where allocation.credit_from_id is null)
            ) as id, payment.created_at, payment.date, payment.method,
            payment.id as payment_id, coalesce(payment.group_id, payment.id) as group_id,
            payment.third_party_name, payment.card_fee_cents,
            payer.name as payer_name, staff.name as registered_by,
            min(allocation.id::text) filter (where allocation.credit_from_id is null) as own_id,
            coalesce(sum(allocation.net) filter (where allocation.credit_from_id is null), 0) as own,
            sum(allocation.net) as net,
            coalesce(sum(allocation.left_out) filter (where allocation.credit_from_id is null), 0)
              as left_out
          from standing allocation
          join "PaymentEntry" payment on payment.id = allocation.payment_entry_id
          join "Payer" payer on payer.id = payment.payer_id
          left join "User" staff on staff.id = payment.created_by_id
          where allocation.source_id = installment.id
          group by payment.id, payer.id, staff.id
        ) found) receipt where receipt.place = 1)
`;

const chargesJson = ({ chargeIds }: Pick<Reader, "chargeIds">): Prisma.Sql => Prisma.sql`
      'charges', (select coalesce(json_agg(json_build_object(
        'id', installment.id,
        'orderId', "order".id,
        'sequence', installment.sequence_number,
        'kind', "order".kind,
        'registrationId', (select id from registration where id = "order".registration_id),
        'contractId', "order".contract_id,
        'description', coalesce(installment.description, "order".description, material.name),
        'due', installment.due_date,
        'ofDay', installment.of_day,
        'cents', installment.amount_cents,
        'recordedLate', installment.recorded_late,
        'bookKept', installment.book_kept,
        'payer', (select json_build_object('id', payer.id, 'name', payer.name)
          from "Payer" payer where payer.id = "order".payer_id),
        'waived', installment.waived_at is not null,
        'canceled', "order".cancelled_at is not null,
        'agreedTerms', installment.agreed_terms::text,
        'adjustments', (select coalesce(json_agg(json_build_object(
          'type', entry.type,
          'role', entry.role,
          'receiptId', entry.payment_allocation_id,
          'chargeOnly', entry.charge_only,
          'imported', (${Prisma.raw(matchesImportSql("entry"))}),
          'on', coalesce(
            entry.effective_date, (entry.created_at at time zone 'America/Sao_Paulo')::date
          ),
          'cents', entry.amount_cents
        ) order by entry.id), '[]') from "InstallmentAdjustment" entry
          where entry.installment_id = installment.id and entry.deleted_at is null
            and not ${Prisma.raw(leftoverSql("entry"))}),
        ${receiptsJson},
        'credits', (select coalesce(json_agg(json_build_object(
          'from', credit_from_id, 'cents', net
        ) order by credit_from_id), '[]') from (
          select credit_from_id, sum(net) as net from standing
          where installment_id = installment.id and credit_from_id is not null and net > 0
          group by credit_from_id
        ) credit),
        'planned', case when installment.planned_external_installments is not null
          or material.payment = 'INSTALLMENTS' then json_build_object(
            'method', installment.planned_method,
            'installments',
              coalesce(installment.planned_external_installments, material.quoted_installments),
            'feePct', coalesce(installment.planned_card_fee_pct, material.card_fee_pct, 0),
            'feeCents', coalesce(installment.planned_card_fee_cents, material.card_fee_cents, 0)
          ) end,
        'agreements', (select coalesce(json_agg(json_build_object(
          'id', agreement.id,
          'on', agreement.effective_date,
          'previousDue', agreement.previous_due_date,
          'newDue', agreement.new_due_date,
          'reductionCents', agreement.reduction_cents,
          'reason', agreement.reason,
          'actorName', agreement.actor_name,
          'undone', agreement.deleted_at is not null,
          'at', to_char(agreement.created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
          'negotiation', case when agreement.command_fingerprint <> ${LEDGER_AGREEMENT}
            then agreement.command_id end
        ) order by agreement.created_at desc, agreement.id), '[]')
          from "InstallmentAgreement" agreement where agreement.installment_id = installment.id)
      ) order by installment.due_date, installment.id), '[]')
        from own_order
        join "Order" "order" on "order".id = own_order.id
        join "Installment" installment on installment.order_id = "order".id
          and installment.deleted_at is null and installment.excess_of_id is null
          ${chargeIds ? Prisma.sql`and installment.id = any(${chargeIds}::uuid[])` : Prisma.empty}
        left join "MaterialOrder" material on material.order_id = "order".id)
`;

const moneyKeptJson = (input: Pick<Reader, "studentId">): Prisma.Sql => Prisma.sql`
      'holdings', (select coalesce(json_agg(json_build_object(
        'from', installment.excess_of_id,
        'registrationId', "order".registration_id,
        'contractId', "order".contract_id,
        'cents', standing.net
      ) order by installment.id), '[]')
        from standing
        join "Installment" installment on installment.id = standing.installment_id
          and installment.excess_of_id is not null and standing.net > 0
        join "Order" "order" on "order".id = installment.order_id),
      'statusChanges', (select coalesce(json_agg(json_build_object(
        'id', id, 'undone', undone, 'before', status_before, 'after', status_after
      ) order by position), '[]') from student_ledger_changes
        where student_id = ${input.studentId}::uuid and status_after is not null),
      'orders', (select coalesce(json_agg(json_build_object(
        'enrollmentId', sheet -> 'input' -> 'enrollmentId', 'ids', sheet -> 'input' -> 'order'
      ) order by position), '[]') from student_ledger_changes
        where student_id = ${input.studentId}::uuid and not undone
          and sheet -> 'input' -> 'order' is not null),
      'changes', (select coalesce(json_agg(json_build_object(
        'id', id,
        'at', to_char(created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
        'text', text,
        'undone', undone,
        'newPayer', (select payer.name from "Payer" payer
          where payer.created_by_id = actor_id and payer.deleted_at is null
            and payer.created_at = student_ledger_changes.created_at limit 1),
        'enrollments', enrollments,
        'charges', charges,
        'others', (select coalesce(json_agg(json_build_object(
          'studentId', student.id,
          'studentName', student.full_name,
          'before', other.charge -> 'before',
          'after', other.charge -> 'after'
        ) order by other.position), '[]')
          from jsonb_array_elements(others) with ordinality as other(charge, position)
          join "Student" student on student.id = (other.charge ->> 'studentId')::uuid)
      ) order by position), '[]') from student_ledger_changes
        where student_id = ${input.studentId}::uuid)
`;

const optionsJson = (input: Pick<Reader, "today">): Prisma.Sql => Prisma.sql`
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
      'contractEdits', (select coalesce(json_agg(json_build_object(
        'id', id, 'contractId', contract_id, 'reason', reason,
        'changes', snapshot ->> 'changes',
        'isUndo', snapshot ->> 'undoes' is not null,
        'undone', exists (select 1 from "ContractRestructure" back
          where back.contract_id = edit.contract_id and back.deleted_at is null
            and back.snapshot ->> 'undoes' = edit.id::text),
        'at', to_char(created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
        'on', effective_date,
        -- Taking one back gives the terms before it to the same installments.
        'terms', (select operation ->> 'scope'
          from jsonb_array_elements(coalesce(snapshot -> 'operations', (
            select made.snapshot -> 'operations' from "ContractRestructure" made
            where made.contract_id = edit.contract_id
              and made.id::text = edit.snapshot ->> 'undoes'))) operation
          where operation ->> 'type' = 'SET_TERMS' limit 1)
      ) order by created_at, id), '[]') from "ContractRestructure" edit
        where contract_id in (select id from contract) and deleted_at is null),
      'soldBooks', (select coalesce(json_agg(json_build_object(
        'stageId', stage_id, 'name', name, 'orderId', id, 'on', sold_on
      ) order by stage_id), '[]') from (
        select distinct on (book.stage_id) book.stage_id, stage.name, "order".id,
          ("order".created_at at time zone 'America/Sao_Paulo')::date as sold_on
        from own_order
        join "Order" "order" on "order".id = own_order.id and "order".cancelled_at is null
        join "MaterialOrder" material on material.order_id = "order".id
        cross join lateral (
          select stage_id from "MaterialOrderItem" where order_id = "order".id
          union select material.stage_id
        ) book
        join "Stage" stage on stage.id = book.stage_id
        order by book.stage_id, "order".created_at desc, "order".id
      ) sold),
      'lastPayer', (select json_build_object('id', payer.id, 'name', payer.name)
        from own_order join "Order" "order" on "order".id = own_order.id
        join "Payer" payer on payer.id = "order".payer_id and payer.deleted_at is null
        order by "order".created_at desc, "order".id limit 1),
      'classes', (select coalesce(json_agg(json_build_object(
        'id', class.id, 'name', class.portal_class_name, 'semesterId', class.semester_id
      ) order by class.portal_class_name, class.id), '[]')
        from "Class" class
        join "Semester" period on period.id = class.semester_id
        where class.deleted_at is null and class.status = 'ACTIVE'
          and period.end_date >= ${input.today}::date),
      'semesters', ${Prisma.raw(SEMESTERS)},
      'methods', (select coalesce(json_agg(json_build_object(
        'code', code, 'name', name, 'credit', allows_external_installments
      ) order by sort_order, name), '[]') from payment_methods where active and deleted_at is null),
      'cardRates', (select json_build_object(
        'byTimes', material_card_fee_rates, 'pct', material_card_fee_pct
      ) from "FinanceSettings" where id = 'singleton')
`;

/**
 * Everything the student's finance page needs, in one trip to the database. The parts of a charge
 * are found by their indexes on the installment, so the cost follows the student and not the school.
 */
const ledgerSql = (input: Reader): Prisma.Sql => Prisma.sql`
    ${ownRows(input)}
    select json_build_object(
      'status', student.status,
      'linking', ${Prisma.raw(REGISTRATION_FACTS)},
      ${agreementsJson()},
      ${staysJson(input)},
      ${chargesJson(input)},
      ${moneyKeptJson(input)},
      ${elsewhereJson(input)},
      ${optionsJson(input)}
    ) as ledger
    from "Student" student where id = ${input.studentId}::uuid and deleted_at is null
`;

export async function loadLedgerRows(
  database: Pick<FinanceDatabase, "$queryRaw">,
  input: { studentId: string; today: string },
): Promise<LedgerRows | null> {
  const [row] = await database.$queryRaw<{ ledger: LedgerRows }[]>(
    // Planning it takes longer than running it, and a save reads it several times.
    Prisma.sql`${Prisma.raw(KEEP_PLAN)} ${ledgerSql(input)}`,
  );
  return row?.ledger ?? null;
}

/** The same reading for the students a list shows; `student` is the name each reading uses inside. */
export async function loadLedgerRowsOf(
  database: Pick<FinanceDatabase, "$queryRaw">,
  {
    studentIds,
    ...reader
  }: { studentIds: readonly string[] } & Pick<Reader, "today" | "chargeIds">,
): Promise<{ studentId: string; ledger: LedgerRows }[]> {
  if (studentIds.length === 0) return [];
  return database.$queryRaw`
    select listed.id as "studentId", own.ledger from "Student" listed
    cross join lateral (${ledgerSql({ studentId: Prisma.sql`listed.id`, ...reader })}) own
    where listed.id = any(${studentIds}::uuid[])
  `;
}
