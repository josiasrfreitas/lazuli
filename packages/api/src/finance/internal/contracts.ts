import { settleRegistrations } from "@lazuli/db/registrations";
import { enrollmentFeeOrderData } from "./contract-enrollment-fee.js";
import { materialOrderData, receiveNewMaterial } from "./contract-materials.js";
import { readMaterialCoverage } from "@lazuli/db/material-purchases";
import { assertBooksNotSold } from "./material-resale.js";
import { searchIds } from "../../search.js";
import { createHash } from "node:crypto";

import {
  saoPauloDateOnly,
  previewMonthlyContract,
  type ContractFinancialStatus,
  type MonthlyContractTerms,
} from "@lazuli/domain";
import type { FinanceSettings, Prisma } from "@lazuli/db";
import type { CreateMonthlyContractInput } from "@lazuli/validators";
import { TRPCError } from "@trpc/server";

import { enrollmentsByContract } from "./contract-enrollments.js";
import { contractSelect, toRow, type ContractListRow } from "./contracts-select.js";
import { groupedContractPage } from "./grouped-contract-page.js";
import { contractStatusPage } from "./contract-status-page.js";
import { overdueTodayByContract } from "./overdue-contracts.js";
import { createStudent } from "../../students/data.js";
import { lockStudent } from "../../students/lock.js";
import { createContractPayer } from "./payers.js";
import { toDateOnly, type FinanceDatabase } from "./shared.js";
import { assertCreationCommandOwner, lockCreationCommand } from "../../creation-command.js";

const ISO_DATE_LENGTH = 10;

const DUE_DAY_START = 8;
const DUE_DAY_END = 10;

export function contractFingerprint(values: CreateMonthlyContractInput): string {
  return createHash("sha256").update(JSON.stringify(values)).digest("hex");
}

export async function findCommandResult(
  database: FinanceDatabase,
  values: CreateMonthlyContractInput,
): Promise<ContractListRow | null> {
  await assertCreationCommandOwner(database, { id: values.commandId, owner: "contract" });
  const existing = await database.contract.findUnique({
    where: { commandId: values.commandId },
    select: contractSelect,
  });
  if (!existing) return null;
  if (existing.commandFingerprint !== contractFingerprint(values)) {
    throw new TRPCError({
      code: "CONFLICT",
      message: "Identidade de criação usada com dados diferentes.",
    });
  }
  return toRow(existing);
}

type PriorContract = Prisma.ContractGetPayload<Record<string, never>>;
type AgreedTerm = "punctualityDiscountPct" | "fixedLateFeeCents";
/** The school always has these terms; a contract may have been registered without them. */
type ContractSettings = Omit<FinanceSettings, AgreedTerm> & Pick<PriorContract, AgreedTerm>;
type ReadyTerms = {
  settings: ContractSettings;
  /** Books are priced by the school's settings of today, also in a renewal. */
  school: FinanceSettings | null;
  punctualityDiscountPct: number | null;
  preview: ReturnType<typeof previewMonthlyContract>;
};
type ReadySettings = ContractSettings & {
  tuitionCeilingCents: number;
  maximumDiscountPct: NonNullable<FinanceSettings["maximumDiscountPct"]>;
};

async function assertContractParties(
  database: FinanceDatabase,
  values: CreateMonthlyContractInput,
): Promise<void> {
  const [payer, student] = await Promise.all([
    values.payerId
      ? database.payer.findFirst({
          where: { id: values.payerId, deletedAt: null },
          select: { id: true },
        })
      : null,
    values.studentId
      ? database.student.findFirst({
          where: { id: values.studentId, deletedAt: null },
          select: { id: true },
        })
      : null,
  ]);
  if ((!payer && !values.newPayer) || (!student && !values.newStudent))
    throw new TRPCError({ code: "NOT_FOUND", message: "Aluno ou pagador não encontrado." });
}

async function readyTerms(input: {
  database: FinanceDatabase;
  values: CreateMonthlyContractInput;
}): Promise<ReadyTerms> {
  const { database, values } = input;
  const [schoolSettings] = await Promise.all([
    database.financeSettings.findUnique({ where: { id: "singleton" } }),
    assertContractParties(database, values),
  ]);
  const prior = await renewalPrior(database, values);
  const settings = priorSettings(schoolSettings, prior);
  assertReadySettings(settings, prior !== null);
  const standard = settings.punctualityDiscountPct;
  // Null is an answer of its own: a contract without the term, not one with zero.
  const punctualityDiscountPct =
    values.punctualityDiscountPct === undefined
      ? standard && Number(standard)
      : values.punctualityDiscountPct;
  return {
    settings,
    school: schoolSettings,
    punctualityDiscountPct,
    preview: monthlyPreview({
      ...values,
      punctualityDiscountPct: punctualityDiscountPct ?? 0,
      tuitionCeilingCents: settings.tuitionCeilingCents,
      maximumDiscountPct: Number(settings.maximumDiscountPct),
    }),
  };
}

async function renewalPrior(
  database: FinanceDatabase,
  values: CreateMonthlyContractInput,
): Promise<PriorContract | null> {
  if (values.renewedFromId)
    await database.$queryRaw`SELECT id FROM "Contract" WHERE id = ${values.renewedFromId}::uuid FOR UPDATE`;
  const prior = values.renewedFromId
    ? await database.contract.findFirst({
        where: {
          id: values.renewedFromId,
          deletedAt: null,
          ...(values.studentId === undefined ? {} : { studentId: values.studentId }),
          terminatedAt: null,
        },
      })
    : null;
  assertPriorCanRenew(prior, values);
  if (prior) {
    await database.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`contract-renewal:${prior.id}`}, 0))`;
    const existing = await database.contract.findFirst({
      where: { renewedFromId: prior.id, deletedAt: null, terminatedAt: null },
    });
    if (existing)
      throw new TRPCError({
        code: "CONFLICT",
        message: "Este contrato já possui uma renovação. Consulte o financeiro do aluno.",
      });
  }
  return prior;
}

function assertPriorCanRenew(
  prior: PriorContract | null,
  values: CreateMonthlyContractInput,
): void {
  if (
    values.renewedFromId &&
    (!prior ||
      !values.studentId ||
      !prior.endsOn ||
      values.startsOn <= prior.endsOn.toISOString().slice(0, ISO_DATE_LENGTH))
  )
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "A renovação deve ser do mesmo aluno e começar após o contrato anterior.",
    });
}

function priorSettings(
  schoolSettings: FinanceSettings | null,
  prior: PriorContract | null,
): ContractSettings | null {
  return prior && schoolSettings
    ? {
        ...schoolSettings,
        // Reference prices only warn; the terms below are the client's and go on as they are.
        tuitionCeilingCents: prior.tuitionCeilingCents ?? schoolSettings.tuitionCeilingCents,
        maximumDiscountPct: prior.maximumDiscountPct ?? schoolSettings.maximumDiscountPct,
        punctualityDiscountPct:
          prior.standardPunctualityDiscountPct ?? prior.punctualityDiscountPct,
        fixedLateFeeCents: prior.fixedLateFeeCents,
        interestRatePctMonthly: prior.interestRatePctMonthly,
        cancellationFeePct: prior.cancellationFeePct,
      }
    : schoolSettings;
}

function assertReadySettings(
  settings: ContractSettings | null,
  renewing: boolean,
): asserts settings is ReadySettings {
  if (
    !settings ||
    settings.tuitionCeilingCents === null ||
    settings.maximumDiscountPct === null ||
    (!renewing &&
      (settings.interestRatePctMonthly === null || settings.cancellationFeePct === null))
  ) {
    throw new TRPCError({
      code: "PRECONDITION_FAILED",
      message: "Configure os ajustes financeiros antes de criar um contrato.",
    });
  }
}

function monthlyPreview(terms: MonthlyContractTerms): ReturnType<typeof previewMonthlyContract> {
  try {
    return previewMonthlyContract(terms);
  } catch {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "Confira a mensalidade, a bolsa e a quantidade de parcelas.",
    });
  }
}

type PersistContractInput = {
  studentId: string;
  payerId: string;
  database: FinanceDatabase;
  values: CreateMonthlyContractInput;
  staffUserId: string;
  terms: ReadyTerms;
};

function normalizedAgreement(agreement: string | null | undefined): string | null {
  return agreement?.trim() || null;
}

function plannedBooksData(
  books: PersistContractInput["values"]["books"],
): Pick<Prisma.ContractUncheckedCreateInput, "plannedBooks"> {
  if (!books) return {};
  return {
    plannedBooks: {
      create: books.map((book, index) => ({
        semester: index + 1,
        stageId: book.stageId,
        acquisitionSemester: book.acquisitionSemester,
        agreedPriceCents: book.agreedPriceCents ?? null,
      })),
    },
  };
}

function agreedLateTerms(
  values: CreateMonthlyContractInput,
  terms: ReadyTerms,
): Pick<
  Prisma.ContractUncheckedCreateInput,
  | "punctualityDiscountPct"
  | "standardPunctualityDiscountPct"
  | "fixedLateFeeCents"
  | "interestRatePctMonthly"
> {
  const { settings } = terms;
  return {
    punctualityDiscountPct:
      (values.scholarshipPct ?? 0) > 0 && terms.punctualityDiscountPct !== null
        ? 0
        : terms.punctualityDiscountPct,
    standardPunctualityDiscountPct: terms.punctualityDiscountPct,
    // Fine and interest are agreed per contract; the prior terms only suggest them.
    fixedLateFeeCents: values.fixedLateFeeCents ?? settings.fixedLateFeeCents,
    interestRatePctMonthly:
      values.interestRatePctMonthly === undefined
        ? settings.interestRatePctMonthly
        : values.interestRatePctMonthly,
  };
}

/** A new contract goes to the registration that was waiting for it, or makes its own. */
async function createLinked<Select extends Prisma.ContractSelect>(
  database: FinanceDatabase,
  input: { data: Prisma.ContractUncheckedCreateInput; select: Select },
): Promise<Prisma.ContractGetPayload<{ select: Select }>> {
  const contract = await database.contract.create(input);
  await settleRegistrations(database, [input.data.studentId]);
  return contract;
}

async function persistContract(input: PersistContractInput): Promise<ContractListRow> {
  const { database, values, terms } = input;
  const { settings, preview } = terms;
  const orders = await contractOrders(input);
  // After the price checks, so a stale quote still reports itself first.
  await assertBooksNotSold(database, {
    studentId: input.studentId,
    stageIds: contractAcquisitions(values).flatMap((material) => material.stageIds),
  });
  const data: Prisma.ContractUncheckedCreateInput = {
    commandId: values.commandId,
    commandFingerprint: contractFingerprint(values),
    renewedFromId: values.renewedFromId ?? null,
    payerId: input.payerId,
    studentId: input.studentId,
    agreedOn: toDateOnly(values.agreedOn),
    startsOn: toDateOnly(values.startsOn),
    durationMonths: values.durationMonths,
    endsOn: toDateOnly(preview.endsOn),
    monthlyAmountCents: preview.chargedMonthlyCents,
    baseMonthlyAmountCents: values.monthlyAmountCents,
    scholarshipPct: values.scholarshipPct ?? 0,
    scholarshipAgreement: normalizedAgreement(values.scholarshipAgreement),
    tuitionCeilingCents: settings.tuitionCeilingCents,
    maximumDiscountPct: settings.maximumDiscountPct,
    ...agreedLateTerms(values, terms),
    cancellationFeePct: settings.cancellationFeePct,
    ...plannedBooksData(values.books),
    orders: { create: orders },
  };
  const received = (values.books ?? []).flatMap((book) =>
    book.acquisition?.receivedMethod ? [book.acquisition] : [],
  );
  if (received.length === 0)
    return toRow(await createLinked(database, { data, select: contractSelect }));
  const contract = await createLinked(database, { data, select: receivedMaterialSelect });
  for (const material of received) {
    const order = contract.orders.find((row) => row.material?.stageId === material.stageIds[0]);
    if (!order) throw new Error("Cobrança do material não encontrada.");
    await receiveNewMaterial({ ...input, order, material, date: values.agreedOn });
  }
  return toRow(
    await database.contract.findUniqueOrThrow({
      where: { id: contract.id },
      select: contractSelect,
    }),
  );
}

/** Only material installment IDs and amounts are needed to post receipts at creation. */
const receivedMaterialSelect = {
  id: true,
  orders: {
    where: { kind: "MATERIAL", deletedAt: null },
    select: {
      material: { select: { stageId: true } },
      installments: {
        where: { deletedAt: null },
        orderBy: { sequenceNumber: "asc" },
        select: { id: true, amountCents: true },
      },
    },
  },
} satisfies Prisma.ContractSelect;

function contractAcquisitions(
  values: CreateMonthlyContractInput,
): NonNullable<CreateMonthlyContractInput["material"]>[] {
  return (
    values.books?.flatMap((book) => (book.acquisition ? [book.acquisition] : [])) ??
    (values.material ? [values.material] : [])
  );
}

async function contractOrders(
  input: PersistContractInput,
): Promise<Prisma.OrderCreateWithoutContractInput[]> {
  const {
    database,
    values,
    staffUserId,
    terms: { school, preview },
  } = input;
  const enrollmentFee = values.enrollmentFeeCents
    ? enrollmentFeeOrderData({
        fee: {
          amountCents: values.enrollmentFeeCents,
          dueDate: values.enrollmentFeeDueDate ?? values.agreedOn,
        },
        staffUserId,
      })
    : null;
  const acquisitions = contractAcquisitions(values);
  const materials = [];
  for (const material of acquisitions)
    materials.push(
      await materialOrderData({
        database,
        material,
        settings: school,
        firstDueDate: material.firstDueDate ?? values.firstDueDate,
        // A date outside the term is a warning in the preview, not a refusal.
        period: {},
        staffUserId,
      }),
    );
  return [
    ...(preview.principalAmountCents > 0
      ? [tuitionOrderData({ values, preview, staffUserId })]
      : []),
    ...(enrollmentFee ? [enrollmentFee] : []),
    ...materials,
  ];
}

function tuitionOrderData(input: {
  values: CreateMonthlyContractInput;
  preview: ReturnType<typeof previewMonthlyContract>;
  staffUserId: string;
}): Prisma.OrderCreateWithoutContractInput {
  const { values, preview, staffUserId } = input;
  return {
    kind: "TUITION",
    principalAmountCents: preview.principalAmountCents,
    startDate: toDateOnly(values.startsOn),
    dueDay: values.dueDay ?? Number(values.firstDueDate.slice(DUE_DAY_START, DUE_DAY_END)),
    firstDueDate: toDateOnly(values.firstDueDate),
    installmentCount: preview.installments.length,
    createdBy: { connect: { id: staffUserId } },
    updatedBy: { connect: { id: staffUserId } },
    installments: {
      create: preview.installments.map((row) => ({
        sequenceNumber: row.sequenceNumber,
        amountCents: row.amountCents,
        dueDate: toDateOnly(row.dueDate),
        createdById: staffUserId,
        updatedById: staffUserId,
      })),
    },
  };
}

export async function createMonthlyContract(input: {
  database: FinanceDatabase;
  values: CreateMonthlyContractInput;
  staffUserId: string;
}): Promise<ContractListRow> {
  await lockCreationCommand(input.database, input.values.commandId);
  const prior = await findCommandResult(input.database, input.values);
  if (prior) return prior;
  // A student being deleted finishes first, and then is no longer found here.
  if (input.values.studentId) await lockStudent(input.database, input.values.studentId);
  const terms = await readyTerms(input);
  let studentId = input.values.studentId!;
  if (input.values.newStudent) {
    const student = await createStudent({
      authorId: input.staffUserId,
      database: input.database,
      values: input.values.newStudent,
    });
    studentId = student.id;
  }
  let payerId = input.values.payerId!;
  if (input.values.newPayer) {
    const payer = await createContractPayer({ ...input, values: input.values.newPayer });
    payerId = payer.id;
  }
  return persistContract({ ...input, terms, payerId, studentId });
}

type ContractListOptions = {
  page: number;
  query?: string;
  payerId?: string | undefined;
  studentId?: string | undefined;
  followUp?: boolean | undefined;
  grouped?: boolean | undefined;
  materialState?: "ACQUIRED" | "PLANNED" | undefined;
  scheduleType?: "REGULAR" | "PERSONALIZED" | "VIP" | undefined;
  startsFrom?: string | undefined;
  endsTo?: string | undefined;
  status?: ContractFinancialStatus | undefined;
  now?: Date;
};

function contractListWhere(options: ContractListOptions): Prisma.ContractWhereInput {
  const today = new Date(saoPauloDateOnly(options.now ?? new Date()));
  return {
    ...(options.scheduleType
      ? {
          student: {
            enrollments: {
              some: {
                deletedAt: null,
                entryDate: { lte: today },
                OR: [{ exitDate: null }, { exitDate: { gt: today } }],
                class: { scheduleType: options.scheduleType, deletedAt: null },
              },
            },
          },
        }
      : {}),
    commandId: { not: null },
    deletedAt: null,
    ...(options.payerId ? { payerId: options.payerId } : {}),
    ...(options.studentId ? { studentId: options.studentId } : {}),
    ...(options.startsFrom ? { endsOn: { gte: toDateOnly(options.startsFrom) } } : {}),
    ...(options.endsTo ? { startsOn: { lte: toDateOnly(options.endsTo) } } : {}),
  };
}

const CONTRACT_PAGE_SIZE = 25;

async function listGroupedContracts(
  database: FinanceDatabase,
  options: ContractListOptions & { now: Date },
): ReturnType<typeof listContracts> {
  const grouped = await groupedContractPage(database, options);
  const contracts = await database.contract.findMany({
    where: { id: { in: grouped.ids } },
    select: contractSelect,
  });
  const enrollments = await enrollmentsByContract(database, { contracts, now: options.now });
  const byId = new Map(contracts.map((contract) => [contract.id, contract]));
  const coverage = await readMaterialCoverage(database, [
    ...new Set(contracts.map((row) => row.student.id)),
  ]);
  return {
    rows: grouped.ids.flatMap((id) => {
      const row = byId.get(id);
      if (!row) return [];
      const materials = grouped.materials.get(row.student.id) ?? [];
      return [
        {
          ...toRow(row, { now: options.now, coverage: coverage.get(row.student.id) }),
          enrollment: enrollments.get(id)?.enrollment ?? null,
          overdueTodayCents: enrollments.get(id)?.overdueTodayCents ?? 0,
          renewalPending: grouped.renewals.has(id),
          materialDue: materials.find((book) => book.status === "ACQUIRE")?.name ?? null,
          materialOutlook: materials,
        },
      ];
    }),
    page: options.page,
    pageSize: CONTRACT_PAGE_SIZE,
    total: grouped.total,
  };
}

export async function listContracts(
  database: FinanceDatabase,
  options: ContractListOptions,
): Promise<{
  rows: ContractListRow[];
  page: number;
  pageSize: number;
  total: number;
}> {
  const { page, now = new Date() } = options;
  const pageSize = CONTRACT_PAGE_SIZE;
  if (options.grouped) {
    return listGroupedContracts(database, { ...options, now });
  }
  const where = contractListWhere(options);
  if (options.query) {
    const [students, payers] = await Promise.all([
      searchIds(database, { table: "Student", query: options.query }),
      searchIds(database, { table: "Payer", query: options.query }),
    ]);
    if (students !== undefined && payers !== undefined)
      where.OR = [{ student: { id: students } }, { payer: { id: payers } }];
  }
  if (options.status) {
    const match = await contractStatusPage(database, { ...options, status: options.status, now });
    const selected = await database.contract.findMany({
      where: { id: { in: match.ids } },
      select: contractSelect,
    });
    const overdue = await overdueTodayByContract(database, { contracts: selected, now });
    const byId = new Map(selected.map((row) => [row.id, row]));
    return {
      rows: match.ids.map((id) => {
        const row = byId.get(id);
        if (!row) throw new Error("Contrato filtrado não encontrado.");
        return { ...toRow(row, { now }), overdueTodayCents: overdue.get(id) ?? 0 };
      }),
      page,
      pageSize,
      total: match.total,
    };
  }
  const [total, rows] = await Promise.all([
    database.contract.count({ where }),
    database.contract.findMany({
      where,
      select: contractSelect,
      orderBy: [{ agreedOn: "desc" }, { id: "desc" }],
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
  ]);
  const overdue = await overdueTodayByContract(database, { contracts: rows, now });
  return {
    rows: rows.map((row) => ({
      ...toRow(row, { now }),
      overdueTodayCents: overdue.get(row.id) ?? 0,
    })),
    page,
    pageSize,
    total,
  };
}

export async function readContractOffer(database: FinanceDatabase): Promise<{
  tuitionCeilingCents: number;
  maximumDiscountPct: number;
  punctualityDiscountPct: number;
  fixedLateFeeCents?: number;
  interestRatePctMonthly: number;
  cancellationFeePct: number;
} | null> {
  const row = await database.financeSettings.findUnique({ where: { id: "singleton" } });
  if (
    !row ||
    row.tuitionCeilingCents === null ||
    row.maximumDiscountPct === null ||
    row.interestRatePctMonthly === null ||
    row.cancellationFeePct === null
  )
    return null;
  return {
    tuitionCeilingCents: row.tuitionCeilingCents,
    maximumDiscountPct: Number(row.maximumDiscountPct),
    punctualityDiscountPct: Number(row.punctualityDiscountPct),
    fixedLateFeeCents: row.fixedLateFeeCents,
    interestRatePctMonthly: Number(row.interestRatePctMonthly),
    cancellationFeePct: Number(row.cancellationFeePct),
  };
}

export async function contractSnapshot(
  database: FinanceDatabase,
  options: {
    now: Date;
    agreedOn: Prisma.DateTimeNullableFilter;
    students?: readonly string[] | undefined;
    payers?: readonly string[] | undefined;
    take: number;
  },
): Promise<(ContractListRow & { terminatedAt: Date | null })[]> {
  const rows = await database.contract.findMany({
    where: {
      ...contractListWhere({ page: 1, now: options.now }),
      agreedOn: options.agreedOn,
      ...(options.students && { studentId: { in: [...options.students] } }),
      ...(options.payers && { payerId: { in: [...options.payers] } }),
    },
    select: contractSelect,
    take: options.take,
  });
  return rows.map((row) => ({
    ...toRow(row, { now: options.now }),
    terminatedAt: row.terminatedAt,
  }));
}
