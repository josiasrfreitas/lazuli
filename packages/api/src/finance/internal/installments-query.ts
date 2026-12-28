import type { DatabaseClient, KyselyDatabase } from "@lazuli/db";
import {
  FINANCE_OVERDUE_PAYERS_PAGE_SIZE,
  type ChargeSource,
  type FinanceInstallmentRow,
  type FinanceInstallmentsInput,
} from "@lazuli/validators";
import { normalizeSearch } from "@lazuli/domain";
import { searchMatchKysely } from "../../search.js";
import { leftoverSql } from "./canceled-leftovers.js";
import { punctualityPctSql } from "./installment-terms.js";
import { type QueryCreator, type RawBuilder, type SelectExpression, sql } from "kysely";

type QueryInput = {
  installmentIds?: readonly string[] | undefined;
  payerIds?: readonly string[] | undefined;
  allocationThrough?: string | undefined;
  kysely: DatabaseClient["$kysely"];
  businessDate: string;
  search: string | undefined;
} & Pick<
  FinanceInstallmentsInput,
  | "studentId"
  | "contractId"
  | "payerId"
  | "statuses"
  | "origins"
  | "dueFrom"
  | "dueTo"
  | "amountFromCents"
  | "amountToCents"
>;
type AggregateDatabase = KyselyDatabase & {
  adjustment_totals: {
    installment_id: string;
    amount_cents: number;
    charges: number;
    has_charges: boolean;
    fixed_discount: number;
  };
  allocation_totals: { installment_id: string; amount_cents: number };
  schedule_totals: { order_id: string; installment_count: number };
};
type LedgerDatabase = KyselyDatabase & { ledger: InstallmentQueryRow & { chargeCents: number } };
type ForecastDatabase = LedgerDatabase & {
  forecast: LedgerDatabase["ledger"] & { forecastCents: number };
};
type OverdueDatabase = LedgerDatabase & {
  qualified_payers: { payerId: string };
  overdue: LedgerDatabase["ledger"];
};
type PayerSummary = {
  payerId: string;
  payerName: string;
  installmentCount: number;
  groupBalanceCents: number;
  maxOverdueDays: number;
};
type SummaryDatabase = OverdueDatabase & { payer_summaries: PayerSummary };
export type OverdueQueryRow = InstallmentQueryRow &
  Pick<PayerSummary, "installmentCount" | "groupBalanceCents" | "maxOverdueDays">;
type GroupedDatabase = LedgerDatabase & {
  qualified_payers: { payerId: string };
  grouped: LedgerDatabase["ledger"];
};
type GroupedSummary = PayerSummary & { groupPaidCents: number };
type GroupedSummaryDatabase = GroupedDatabase & { payer_summaries: GroupedSummary };
export type GroupedQueryRow = InstallmentQueryRow &
  Pick<
    GroupedSummary,
    "installmentCount" | "groupBalanceCents" | "groupPaidCents" | "maxOverdueDays"
  >;
const PAYER_ID_FIELD = "payerId";
const PAYER_NAME_FIELD = "payerName";
const SELECTED_PAYER_ID = "selected_payers.payerId";
const SELECTED_PAYER_OVERDUE_DAYS = "selected_payers.maxOverdueDays";
type LedgerTables =
  | "Installment"
  | "Order"
  | "Contract"
  | "Payer"
  | "MaterialOrder"
  | "adjustment_totals"
  | "allocation_totals"
  | "schedule_totals";

export type InstallmentQueryRow = Omit<
  FinanceInstallmentRow,
  | "payer"
  | "beneficiaries"
  | "owedTodayCents"
  | "suspendedUntil"
  | "terminationRole"
  | "material"
  | "paidOn"
  | "paymentMethodNames"
  | "hasProof"
  | "description"
  | "chargeSource"
> & {
  description: string | null;
  chargeSource: ChargeSource;
  paidOn: string | null;
  material: NonNullable<FinanceInstallmentRow["material"]> | null;
  suspendedUntil: string | null;
  payerId: string;
  payerName: string;
  dueDateSort: string;
};

export async function loadInstallmentCounts(input: QueryInput): Promise<{
  all: number;
  paid: number;
  overdue: number;
}> {
  return overdueQuery(input)
    .selectFrom("ledger")
    .select([
      sql<number>`count(*) filter (where ${matchesSearch(input.search)} and ${matchesFilters(input)})::integer`.as(
        "all",
      ),
      sql<number>`count(*) filter (where status = 'PAID' and ${matchesSearch(input.search)} and ${matchesFilters(input)})::integer`.as(
        "paid",
      ),
      sql<number>`(select count(*)::integer from overdue)`.as("overdue"),
    ])
    .executeTakeFirstOrThrow();
}

export async function loadInstallmentPage(
  input: QueryInput & { view: "all" | "paid"; page: number; pageSize: number },
): Promise<Array<InstallmentQueryRow & { forecastCents: number; forecastBalanceCents: number }>> {
  let query = ledgerQuery(input)
    .selectFrom("ledger")
    .selectAll()
    .select([
      sql<number>`case when status = 'WAIVED' then 0 else ${forecastAmount} end`.as(
        "forecastCents",
      ),
      sql<number>`case when status = 'WAIVED' then 0 else ${forecastAmount} - "paidAmountCents" end`.as(
        "forecastBalanceCents",
      ),
    ])
    .where(matchesSearch(input.search))
    .where(matchesFilters(input))
    .$if(input.view === "paid", (builder) => builder.where("status", "=", "PAID"));
  query =
    input.view === "paid"
      ? query.orderBy("dueDate", "desc").orderBy("installmentId", "asc")
      : query
          .orderBy(
            sql<number>`case when status = 'OVERDUE' then 0 when status in ('DUE_THIS_MONTH', 'UPCOMING') then 1 else 2 end`,
          )
          .orderBy(
            sql<string>`case when ${sql.ref("status")} in ('PAID', 'WAIVED') then ${sql.ref("dueDateSort")} end`,
            "desc",
          )
          .orderBy(
            sql<string>`case when ${sql.ref("status")} not in ('PAID', 'WAIVED') then ${sql.ref("dueDateSort")} end`,
            "asc",
          )
          .orderBy("installmentId", "asc");
  return query
    .limit(input.pageSize)
    .offset((input.page - 1) * input.pageSize)
    .execute();
}

export function ledgerQuery(input: QueryInput): QueryCreator<LedgerDatabase> {
  const aggregates = aggregateQuery(input.kysely, input.allocationThrough);
  const expected = sql<number>`"Installment".amount_cents + coalesce(adjustment_totals.amount_cents, 0)`;
  const paid = sql<number>`coalesce(allocation_totals.amount_cents, 0)`;
  const overdue = sql<number>`greatest(${input.businessDate}::date - "Installment".due_date, 0)`;
  const status = installmentStatus({ expected, paid, overdue, businessDate: input.businessDate });
  return aggregates.with("ledger", (database) => {
    const query = database
      .selectFrom("Installment")
      .innerJoin("Order", "Order.id", "Installment.order_id")
      .leftJoin("Contract", "Contract.id", "Order.contract_id")
      .leftJoin("MaterialOrder", "MaterialOrder.order_id", "Order.id")
      .innerJoin("Payer", (join) =>
        join.on(sql<boolean>`"Payer".id = coalesce("Contract".payer_id, "Order".payer_id)`),
      )
      // Each active installment guarantees a schedule row. A left join lets
      // PostgreSQL skip this count entirely when a report omits scheduleTotal.
      .leftJoin("schedule_totals", "schedule_totals.order_id", "Order.id")
      .leftJoin("adjustment_totals", "adjustment_totals.installment_id", "Installment.id")
      .leftJoin("allocation_totals", "allocation_totals.installment_id", "Installment.id")
      .select(
        ledgerSelection({ expected, paid, overdue, status, businessDate: input.businessDate }),
      )
      .where("Installment.deleted_at", "is", null)
      .where("Order.deleted_at", "is", null)
      .where("Order.cancelled_at", "is", null)
      .where("Payer.deleted_at", "is", null)
      .where("Contract.deleted_at", "is", null)
      .where(studentNotDeleted())
      .where(matchesStudent(input.studentId))
      .where(
        input.installmentIds
          ? sql<boolean>`"Installment".id = any(${input.installmentIds}::uuid[])`
          : sql<boolean>`true`,
      )
      .where(
        input.payerIds
          ? sql<boolean>`"Payer".id = any(${input.payerIds}::uuid[])`
          : sql<boolean>`true`,
      )
      .where(
        input.payerId === undefined
          ? sql<boolean>`true`
          : sql<boolean>`"Payer".id = ${input.payerId}::uuid`,
      )
      .where(input.contractId === undefined ? sql<boolean>`true` : ofContract(input.contractId));
    return query;
  }) as object as QueryCreator<LedgerDatabase>;
}

/** The settlement of an ended contract belongs to it, although the order carries only its payer. */
function ofContract(contractId: string): RawBuilder<boolean> {
  return sql<boolean>`
    ("Order".contract_id = ${contractId}::uuid or "Order".id::text = (
      select ended.termination_snapshot->>'settlementOrderId' from "Contract" ended
      where ended.id = ${contractId}::uuid
    ))
  `;
}

/** A charge of a deleted student is not collected, whoever its payer is. */
function studentNotDeleted(): RawBuilder<boolean> {
  return sql<boolean>`
    not exists (
        select 1 from "Student" owner
        where owner.id = "Contract".student_id and owner.deleted_at is not null
      ) and not exists (
        select 1 from "OrderBeneficiary" link join "Student" owner on owner.id = link.student_id
        where link.order_id = "Order".id and link.deleted_at is null
          and owner.deleted_at is not null
      )
  `;
}

function matchesStudent(studentId: string | undefined): RawBuilder<boolean> {
  if (studentId === undefined) return sql<boolean>`true`;
  return sql<boolean>`
    exists (
        select 1 from "Student" student
        where student.id = ${studentId}::uuid and student.deleted_at is null
          and ("Contract".student_id = student.id or exists (
            select 1 from "OrderBeneficiary" beneficiary
            where beneficiary.order_id = "Order".id and beneficiary.student_id = student.id
              and beneficiary.deleted_at is null
          ))
      )
  `;
}

function aggregateQuery(
  kysely: DatabaseClient["$kysely"],
  through?: string,
): QueryCreator<AggregateDatabase> {
  return kysely
    .with("adjustment_totals", (database) =>
      database
        .selectFrom("InstallmentAdjustment")
        .select("installment_id")
        .select(sql<number>`sum(amount_cents)::integer`.as("amount_cents"))
        .select(
          sql<number>`sum(case when charge_only or type in ('INTEREST','LATE_FEE') then amount_cents else 0 end)::integer`.as(
            "charges",
          ),
        )
        .select(sql<boolean>`bool_or(charge_only or type = 'LATE_FEE')`.as("has_charges"))
        .select(
          sql<number>`coalesce(sum(amount_cents) filter (where role = 'FIXED_DISCOUNT'), 0)::integer`.as(
            "fixed_discount",
          ),
        )
        .where("deleted_at", "is", null)
        .where(sql<boolean>`not ${sql.raw(leftoverSql('"InstallmentAdjustment"'))}`)
        .groupBy("installment_id"),
    )
    .with("allocation_totals", (database) =>
      database
        .selectFrom("PaymentAllocation")
        .innerJoin("PaymentEntry", "PaymentEntry.id", "PaymentAllocation.payment_entry_id")
        .select("PaymentAllocation.installment_id")
        .select(
          sql<number>`
            sum("PaymentAllocation".amount_cents - coalesce((
              select sum(reversal_line.amount_cents)
              from payment_reversal_allocations reversal_line
              join payment_reversals reversal on reversal.id = reversal_line.payment_reversal_id
              where reversal_line.payment_allocation_id = "PaymentAllocation".id
                and reversal_line.deleted_at is null and reversal.deleted_at is null
                ${through ? sql`and reversal.occurred_on <= ${through}::date` : sql``}
            ), 0))::integer
          `.as("amount_cents"),
        )
        .where("PaymentAllocation.deleted_at", "is", null)
        .where("PaymentEntry.deleted_at", "is", null)
        .where(through ? sql<boolean>`"PaymentEntry".date <= ${through}::date` : sql<boolean>`true`)
        .groupBy("PaymentAllocation.installment_id"),
    )
    .with("schedule_totals", (database) =>
      database
        .selectFrom("Installment")
        .select("order_id")
        // Older changes removed rows without renumbering the rest: never "7 de 6".
        .select(
          sql<number>`greatest(count(*), max(sequence_number))::integer`.as("installment_count"),
        )
        .where("deleted_at", "is", null)
        .groupBy("order_id"),
    );
}

function installmentStatus(input: {
  expected: RawBuilder<number>;
  paid: RawBuilder<number>;
  overdue: RawBuilder<number>;
  businessDate: string;
}): RawBuilder<FinanceInstallmentRow["status"]> {
  return sql<
    FinanceInstallmentRow["status"]
  >`case when "Installment".waived_at is not null then 'WAIVED' when ${input.paid} >= ${input.expected} then 'PAID' when ${input.overdue} > 0 then 'OVERDUE' when date_trunc('month', "Installment".due_date) = date_trunc('month', ${input.businessDate}::date) then 'DUE_THIS_MONTH' else 'UPCOMING' end`;
}

const onTimePrice = sql<number>`round(("Installment".amount_cents + coalesce(adjustment_totals.fixed_discount, 0)) * (1 - (${punctualityPctSql}) / 100))::integer`;

// Keep booked balances intact for collection. Receipts cover charges first, but
// uncollected charges are never projected. Eligibility follows quoteSettlement.
const forecastAmount = sql<number>`
  coalesce("onTimeAmountCents",
    greatest("paidAmountCents", "expectedAmountCents" - greatest(0,"chargeCents" - "paidAmountCents")))
`;

export function forecastQuery(input: QueryInput): QueryCreator<ForecastDatabase> {
  return ledgerQuery(input).with("forecast", (db) =>
    db
      .selectFrom("ledger")
      .selectAll()
      .select(forecastAmount.as("forecastCents"))
      .where("status", "!=", "WAIVED"),
  );
}

export const forecastBalance = sql<number>`("forecastCents" - "paidAmountCents")`;

function ledgerSelection(input: {
  expected: RawBuilder<number>;
  paid: RawBuilder<number>;
  overdue: RawBuilder<number>;
  status: RawBuilder<FinanceInstallmentRow["status"]>;
  businessDate: string;
}): ReadonlyArray<SelectExpression<AggregateDatabase, LedgerTables>> {
  return [
    "Installment.id as installmentId",
    "Order.id as orderId",
    "Order.kind as origin",
    sql<InstallmentQueryRow["material"]>`
      case when "MaterialOrder".order_id is not null then json_build_object(
        'name', "MaterialOrder".name,
        'payment', "MaterialOrder".payment,
        'installmentCount', "MaterialOrder".quoted_installments
      ) end
    `.as("material"),
    "Installment.sequence_number as sequenceNumber",
    "schedule_totals.installment_count as scheduleTotal",
    "Payer.id as payerId",
    "Payer.name as payerName",
    sql<string>`to_char("Installment".due_date, 'YYYY-MM-DD')`.as("dueDate"),
    sql<string>`to_char("Installment".due_date, 'YYYY-MM-DD')`.as("dueDateSort"),
    sql<string | null>`
      (
        select to_char(max(payment.date), 'YYYY-MM-DD')
        from "PaymentAllocation" allocation
        join "PaymentEntry" payment on payment.id = allocation.payment_entry_id
        where allocation.installment_id = "Installment".id
          and allocation.deleted_at is null and payment.deleted_at is null
          and allocation.amount_cents > coalesce((
            select sum(reversal_line.amount_cents)
            from payment_reversal_allocations reversal_line
            join payment_reversals reversal on reversal.id = reversal_line.payment_reversal_id
            where reversal_line.payment_allocation_id = allocation.id
              and reversal_line.deleted_at is null and reversal.deleted_at is null
          ), 0)
      )
    `.as("paidOn"),
    "Installment.amount_cents as originalAmountCents",
    input.expected.as("expectedAmountCents"),
    input.paid.as("paidAmountCents"),
    sql<number>`case when "Installment".waived_at is not null then 0 else greatest(${input.expected} - ${input.paid}, 0) end`.as(
      "collectibleBalanceCents",
    ),
    "Order.description as description",
    sql<ChargeSource>`case when "Order".contract_id is null then 'STANDALONE' when "Order".command_id is null then 'CONTRACT' else 'LINKED' end`.as(
      "chargeSource",
    ),
    sql<number>`coalesce(adjustment_totals.charges,0)`.as("chargeCents"),
    sql<number | null>`
      case when "Order".kind = 'TUITION'
        and (${punctualityPctSql}) is not null
        and "Installment".waived_at is null and "Installment".due_date >= ${input.businessDate}::date
        and coalesce(adjustment_totals.amount_cents,0) = coalesce(adjustment_totals.fixed_discount,0)
        and not coalesce(adjustment_totals.has_charges,false)
        and ${input.paid} < ${onTimePrice}
        and not exists (select 1 from "InstallmentAgreement" agreement
          where agreement.installment_id = "Installment".id and agreement.deleted_at is null
          and agreement.new_due_date is not null)
        then ${onTimePrice} end
    `.as("onTimeAmountCents"),
    input.status.as("status"),
    input.overdue.as("overdueDays"),
    sql<string | null>`to_char("Installment".suspended_until, 'YYYY-MM-DD')`.as("suspendedUntil"),
  ] as const;
}

/** Nothing but signs has no spelling to compare, so it is looked for as typed. */
function nameMatches(
  column: "Student.full_name" | "Payer.name",
  search: string,
): RawBuilder<boolean> {
  return normalizeSearch(search)
    ? searchMatchKysely(sql.ref(column), search)
    : sql<boolean>`strpos(${sql.ref(column)}, ${search}) > 0`;
}

/** The names are read once for the whole list, spelled without accents like in every search. */
function matchesSearch(search: string | undefined): RawBuilder<boolean> {
  if (search === undefined) return sql<boolean>`true`;
  const student = nameMatches("Student.full_name", search);
  return sql<boolean>`
    ("payerId" in (
        select "Payer".id from "Payer" where ${nameMatches("Payer.name", search)}
      ) or "orderId" in (
        select "OrderBeneficiary".order_id
        from "OrderBeneficiary" join "Student" on "Student".id = "OrderBeneficiary".student_id
        where "OrderBeneficiary".deleted_at is null and "Student".deleted_at is null and ${student}
        union all
        select "Order".id from "Order" join "Contract" on "Contract".id = "Order".contract_id
        join "Student" on "Student".id = "Contract".student_id
        where "Student".deleted_at is null and ${student}
      ))
  `;
}

function matchesFilters(input: QueryInput): RawBuilder<boolean> {
  const conditions: RawBuilder<boolean>[] = [];
  if (input.statuses?.length)
    conditions.push(sql<boolean>`ledger.status in (${sql.join(input.statuses)})`);
  if (input.origins?.length)
    conditions.push(sql<boolean>`ledger.origin in (${sql.join(input.origins)})`);
  if (input.dueFrom) conditions.push(sql<boolean>`ledger."dueDateSort" >= ${input.dueFrom}`);
  if (input.dueTo) conditions.push(sql<boolean>`ledger."dueDateSort" <= ${input.dueTo}`);
  if (input.amountFromCents !== undefined)
    conditions.push(sql<boolean>`ledger."originalAmountCents" >= ${input.amountFromCents}`);
  if (input.amountToCents !== undefined)
    conditions.push(sql<boolean>`ledger."originalAmountCents" <= ${input.amountToCents}`);
  return conditions.length > 0 ? sql.join(conditions, sql` and `) : sql<boolean>`true`;
}

function overdueQuery(input: QueryInput): QueryCreator<OverdueDatabase> {
  return ledgerQuery(input)
    .with("qualified_payers", (database) =>
      database
        .selectFrom("ledger")
        .select(PAYER_ID_FIELD)
        .distinct()
        .where("status", "=", "OVERDUE")
        .where(matchesFilters(input))
        .where(matchesSearch(input.search)),
    )
    .with("overdue", (database) =>
      database
        .selectFrom("ledger")
        .selectAll()
        .where("status", "=", "OVERDUE")
        .where(matchesFilters(input))
        .where(
          PAYER_ID_FIELD,
          "in",
          database.selectFrom("qualified_payers").select(PAYER_ID_FIELD),
        ),
    );
}

function overdueSummaries(input: QueryInput): QueryCreator<SummaryDatabase> {
  return overdueQuery(input).with("payer_summaries", (database) =>
    database
      .selectFrom("overdue")
      .select([
        PAYER_ID_FIELD,
        PAYER_NAME_FIELD,
        sql<number>`count(*)::integer`.as("installmentCount"),
        sql<number>`sum("collectibleBalanceCents")::double precision`.as("groupBalanceCents"),
        sql<number>`max("overdueDays")::integer`.as("maxOverdueDays"),
      ])
      .groupBy([PAYER_ID_FIELD, PAYER_NAME_FIELD]),
  );
}

export async function loadOverdueTotal(input: QueryInput): Promise<number> {
  const result = await overdueSummaries(input)
    .selectFrom("payer_summaries")
    .select(sql<number>`count(*)::integer`.as("total"))
    .executeTakeFirstOrThrow();
  return result.total;
}

export async function loadOverduePage(
  input: QueryInput & { page: number },
): Promise<OverdueQueryRow[]> {
  return overdueSummaries(input)
    .with("selected_payers", (database) =>
      database
        .selectFrom("payer_summaries")
        .selectAll()
        .orderBy("maxOverdueDays", "desc")
        .orderBy(PAYER_ID_FIELD, "asc")
        .limit(FINANCE_OVERDUE_PAYERS_PAGE_SIZE)
        .offset((input.page - 1) * FINANCE_OVERDUE_PAYERS_PAGE_SIZE),
    )
    .selectFrom("selected_payers")
    .innerJoin("overdue", "overdue.payerId", SELECTED_PAYER_ID)
    .selectAll("overdue")
    .select([
      "selected_payers.installmentCount",
      "selected_payers.groupBalanceCents",
      SELECTED_PAYER_OVERDUE_DAYS,
    ])
    .orderBy(SELECTED_PAYER_OVERDUE_DAYS, "desc")
    .orderBy(SELECTED_PAYER_ID, "asc")
    .orderBy("overdue.dueDate", "asc")
    .orderBy("overdue.installmentId", "asc")
    .execute();
}

function groupedQuery(input: QueryInput): QueryCreator<GroupedDatabase> {
  return ledgerQuery(input)
    .with("qualified_payers", (database) =>
      database
        .selectFrom("ledger")
        .select(PAYER_ID_FIELD)
        .distinct()
        .where(matchesFilters(input))
        .where(matchesSearch(input.search)),
    )
    .with("grouped", (database) =>
      database
        .selectFrom("ledger")
        .selectAll()
        .where(matchesFilters(input))
        .where(
          PAYER_ID_FIELD,
          "in",
          database.selectFrom("qualified_payers").select(PAYER_ID_FIELD),
        ),
    );
}

function groupedSummaries(input: QueryInput): QueryCreator<GroupedSummaryDatabase> {
  return groupedQuery(input).with("payer_summaries", (database) =>
    database
      .selectFrom("grouped")
      .select([
        PAYER_ID_FIELD,
        PAYER_NAME_FIELD,
        sql<number>`count(*)::integer`.as("installmentCount"),
        sql<number>`sum("collectibleBalanceCents")::double precision`.as("groupBalanceCents"),
        sql<number>`sum("paidAmountCents")::double precision`.as("groupPaidCents"),
        sql<number>`max(case when status = 'OVERDUE' then "overdueDays" else 0 end)::integer`.as(
          "maxOverdueDays",
        ),
      ])
      .groupBy([PAYER_ID_FIELD, PAYER_NAME_FIELD]),
  );
}

export async function loadGroupedTotal(input: QueryInput): Promise<number> {
  const result = await groupedSummaries(input)
    .selectFrom("payer_summaries")
    .select(sql<number>`count(*)::integer`.as("total"))
    .executeTakeFirstOrThrow();
  return result.total;
}

export async function loadGroupedPage(
  input: QueryInput & { page: number },
): Promise<GroupedQueryRow[]> {
  return groupedSummaries(input)
    .with("selected_payers", (database) =>
      database
        .selectFrom("payer_summaries")
        .selectAll()
        .orderBy("maxOverdueDays", "desc")
        .orderBy(PAYER_NAME_FIELD, "asc")
        .orderBy(PAYER_ID_FIELD, "asc")
        .limit(FINANCE_OVERDUE_PAYERS_PAGE_SIZE)
        .offset((input.page - 1) * FINANCE_OVERDUE_PAYERS_PAGE_SIZE),
    )
    .selectFrom("selected_payers")
    .innerJoin("grouped", "grouped.payerId", SELECTED_PAYER_ID)
    .selectAll("grouped")
    .select([
      "selected_payers.installmentCount",
      "selected_payers.groupBalanceCents",
      "selected_payers.groupPaidCents",
      SELECTED_PAYER_OVERDUE_DAYS,
    ])
    .orderBy(SELECTED_PAYER_OVERDUE_DAYS, "desc")
    .orderBy("selected_payers.payerName", "asc")
    .orderBy(SELECTED_PAYER_ID, "asc")
    .orderBy("grouped.dueDate", "asc")
    .orderBy("grouped.installmentId", "asc")
    .execute();
}
