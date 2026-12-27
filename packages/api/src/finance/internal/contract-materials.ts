import { materialFinalPriceVersion, materialPriceVersion } from "./material-price-version.js";
import { assertPriceFitsMethod, soldCardFee } from "./card-fee.js";
import { registerPayment } from "./register-payment.js";
import { createHash, randomUUID } from "node:crypto";
import {
  addCalendarMonths,
  materialFinalPriceQuote,
  materialFinalSaleQuote,
  materialPriceQuote,
  materialInstallmentPlan,
  saoPauloDateOnly,
} from "@lazuli/domain";
import type { FinanceSettings, Prisma } from "@lazuli/db";
import { type AddContractMaterialInput, type ContractMaterialInput } from "@lazuli/validators";
import { TRPCError } from "@trpc/server";
import { badRequest } from "../../trpc/errors.js";
import { lockCreationCommand } from "../../creation-command.js";
import { assertBeneficiaryStudentsExist, resolvePayerId } from "./orders.js";
import { assertBooksNotSold } from "./material-resale.js";
import { toDateOnly, toDateOnlyString, type FinanceDatabase } from "./shared.js";
import { readMaterialCardFeeRates } from "./settings.js";
import {
  assertScheduleInPeriod,
  plannedTerms,
  receivableAmounts,
  scheduleMethods,
  withScheduleFees,
} from "./material-schedule.js";

const ISO_DAY_START_INDEX = 8;
const ISO_DATE_LENGTH = 10;
const ISO_YEAR_END_INDEX = 4;
const MONTHS_PER_YEAR = 12;
const ISO_MONTH_START_INDEX = 5;
const ISO_MONTH_END_INDEX = 7;
const FULL_SCHOLARSHIP_PCT = 100;

const materialCatalogScope = {
  deletedAt: null,
  track: { deletedAt: null, productLine: { deletedAt: null, status: "ACTIVE" } },
} satisfies Prisma.StageWhereInput;
type MaterialStage = { id: string; name: string; internalCode: string };
type MaterialPrice = {
  quote: ReturnType<typeof materialFinalPriceQuote>;
  cash: boolean;
  cardFeePct: number;
};

export async function materialOrderData(input: {
  database: FinanceDatabase;
  material: ContractMaterialInput;
  settings: FinanceSettings | null;
  firstDueDate: string;
  scheduleAnchor?: { date: string; offset: number };
  /** Limits a planned schedule to a term; an empty period only checks the order of the dates. */
  period?: { start?: string; end?: string };
  staffUserId: string;
}): Promise<
  Prisma.OrderCreateWithoutContractInput & {
    material: { create: Prisma.MaterialOrderCreateWithoutOrderInput };
    installments: { create: { sequenceNumber: number; amountCents: number; dueDate: Date }[] };
  }
> {
  const { database, material, settings, firstDueDate, staffUserId } = input;
  await assertPriceFitsMethod(database, material);
  const orderedStages = await materialStages(database, material.stageIds);
  const { quote, cash, cardFeePct } = settings
    ? quotedMaterial(material, settings)
    : receivedPrice(material);
  const { receivableCents } = scholarshipQuote(quote, { material, cardFeePct });
  const amounts = receivableAmounts(material, receivableCents);
  assertScheduleInPeriod(material, { firstDueDate, period: input.period });
  const plan = {
    methods: await scheduleMethods(database, material),
    rates: settings
      ? readMaterialCardFeeRates(settings.materialCardFeeRates, Number(settings.materialCardFeePct))
      : {},
  };
  const installments = amounts.map((amountCents, index) => ({
    sequenceNumber: index + 1,
    amountCents,
    dueDate: toDateOnly(
      material.schedule?.[index]?.dueDate ?? addCalendarMonths(firstDueDate, index),
    ),
    createdById: staffUserId,
    updatedById: staffUserId,
    ...plannedTerms(material.schedule?.[index], { amountCents, ...plan }),
  }));
  const sale = materialCreateData({ orderedStages, material, quote, cash, cardFeePct });
  if (material.schedule) withScheduleFees(sale, { receivableCents, installments });
  return {
    kind: "MATERIAL",
    principalAmountCents: receivableCents,
    startDate: toDateOnly(firstDueDate),
    firstDueDate: toDateOnly(firstDueDate),
    dueDay: Number(
      (input.scheduleAnchor?.date ?? firstDueDate).slice(ISO_DAY_START_INDEX, ISO_DATE_LENGTH),
    ),
    installmentCount: amounts.length,
    createdBy: { connect: { id: staffUserId } },
    updatedBy: { connect: { id: staffUserId } },
    material: {
      create: sale,
    },
    installments: { create: installments },
  };
}

function scholarshipQuote(
  quote: ReturnType<typeof materialFinalPriceQuote>,
  { material, cardFeePct }: { material: ContractMaterialInput; cardFeePct: number },
): ReturnType<typeof materialFinalSaleQuote> {
  try {
    return materialFinalSaleQuote({
      quote,
      payment: material.payment,
      scholarshipPct: material.scholarshipPct ?? 0,
      cardFeePct,
      priceOverrideCents: material.priceOverrideCents,
    });
  } catch (error) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: error instanceof Error ? error.message : "Confira os valores da bolsa de material.",
      cause: error,
    });
  }
}

async function materialStages(
  database: FinanceDatabase,
  stageIds: string[],
): Promise<MaterialStage[]> {
  if (new Set(stageIds).size !== stageIds.length)
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "Selecione livros de estágios diferentes.",
    });
  const stages = await database.stage.findMany({
    where: { ...materialCatalogScope, id: { in: stageIds } },
    select: { id: true, name: true, internalCode: true },
  });
  if (stages.length !== stageIds.length)
    throw new TRPCError({ code: "NOT_FOUND", message: "Estágio indisponível." });
  return stageIds.map((id) => stages.find((stage) => stage.id === id)!);
}

function receivedPrice(material: ContractMaterialInput): MaterialPrice {
  const cash = material.payment === "CASH";
  const cashCents = material.priceOverrideCents;
  const cardFeePct = cash ? 0 : material.cardFeeOverridePct;
  if (
    material.quoteVersion !== "AGREED_PRICE" ||
    !material.receivedMethod ||
    !cashCents ||
    cardFeePct === undefined
  )
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "Informe o valor combinado e a forma de pagamento do livro.",
    });
  const quote = materialFinalPriceQuote({ cashCents, cardFeePct });
  if (material.expectedTotalCents !== (cash ? quote.cashCents : quote.totalCents))
    throw new TRPCError({ code: "CONFLICT", message: "Confira o valor recebido pelo livro." });
  return { quote, cash, cardFeePct };
}

function quotedMaterial(material: ContractMaterialInput, settings: FinanceSettings): MaterialPrice {
  const child = material.category === "CHILD";
  const rates = readMaterialCardFeeRates(
    settings.materialCardFeeRates,
    Number(settings.materialCardFeePct),
  );
  const cardFeePct = materialCardFeeRate(material, rates);
  const terms = materialPricingTerms(settings, child);
  const quote = materialFinalPriceQuote({
    cashCents: terms.cashCents * material.stageIds.length,
    cardFeePct,
  });
  const cash = material.payment === "CASH";
  const total = cash ? quote.cashCents : quote.totalCents;
  if (
    total !== material.expectedTotalCents ||
    material.quoteVersion !== materialQuoteVersion({ terms, settings, rates })
  )
    throw new TRPCError({
      code: "CONFLICT",
      message: "O preço do material mudou. Confira o valor atualizado antes de confirmar.",
    });
  if (quote.cashCents === 0)
    throw new TRPCError({
      code: "PRECONDITION_FAILED",
      message: "O material está sem valor de cobrança. Revise o preço em Ajustes.",
    });
  return { quote, cash, cardFeePct };
}

function materialCardFeeRate(
  material: ContractMaterialInput,
  rates: Record<string, number>,
): number {
  const rate =
    material.payment === "CASH" || material.scholarshipPct === FULL_SCHOLARSHIP_PCT
      ? 0
      : (material.cardFeeOverridePct ?? rates[String(material.installmentCount)]);
  if (rate === undefined)
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "Informe a taxa desta compra ou cadastre a taxa padrão em Ajustes.",
    });
  return rate;
}

function materialPricingTerms(
  settings: FinanceSettings,
  child: boolean,
): {
  cashCents: number;
  legacyInstallments: number;
  legacyInstallmentCents: number;
  hasCashPrice: boolean;
} {
  const storedCashCents = child
    ? settings.childMaterialCashPriceCents
    : settings.adultMaterialCashPriceCents;
  const legacyInstallments = child
    ? settings.childMaterialInstallments
    : settings.adultMaterialInstallments;
  const legacyInstallmentCents = child
    ? settings.childMaterialInstallmentCents
    : settings.adultMaterialInstallmentCents;
  return {
    cashCents:
      storedCashCents ??
      materialPriceQuote({
        installments: legacyInstallments,
        installmentCents: legacyInstallmentCents,
        cardFeePct: Number(settings.materialCardFeePct),
      }).cashCents,
    legacyInstallments,
    legacyInstallmentCents,
    hasCashPrice: storedCashCents !== null,
  };
}

function materialQuoteVersion({
  terms,
  settings,
  rates,
}: {
  terms: ReturnType<typeof materialPricingTerms>;
  settings: FinanceSettings;
  rates: Record<string, number>;
}): string {
  return !terms.hasCashPrice && settings.materialCardFeeRates === null
    ? materialPriceVersion(terms.legacyInstallments, {
        installmentCents: terms.legacyInstallmentCents,
        cardFeePct: Number(settings.materialCardFeePct),
      })
    : materialFinalPriceVersion(terms.cashCents, rates);
}

function materialCreateData(input: {
  orderedStages: MaterialStage[];
  material: ContractMaterialInput;
  quote: ReturnType<typeof materialFinalPriceQuote>;
  cash: boolean;
  cardFeePct: number;
}): Prisma.MaterialOrderCreateWithoutOrderInput {
  const { orderedStages, material, quote, cash, cardFeePct } = input;
  const stage = orderedStages[0]!;
  const scholarship = scholarshipQuote(quote, { material, cardFeePct });
  let installments;
  try {
    installments = materialInstallmentPlan(scholarship.chargedCents, material.installmentCount);
  } catch (error) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: error instanceof Error ? error.message : "Confira o parcelamento do material.",
      cause: error,
    });
  }
  return {
    stage: { connect: { id: stage.id } },
    name: orderedStages.map((item) => item.name).join(" + "),
    items: {
      create: orderedStages.map((item, index) => ({
        position: index + 1,
        stage: { connect: { id: item.id } },
        name: item.name,
        stageCode: item.internalCode,
      })),
    },
    stageCode: stage.internalCode,
    category: material.category,
    payment: material.payment,
    listPriceCents: quote.cashCents,
    priceOverrideCents: material.priceOverrideCents ?? null,
    cashDiscountPct: 0,
    chargedAmountCents: scholarship.chargedCents,
    scholarshipPct: material.scholarshipPct ?? 0,
    scholarshipAgreement: material.scholarshipAgreement?.trim() || null,
    cardFeePct: cash ? 0 : cardFeePct,
    cardFeeCents: scholarship.feeCents,
    quotedInstallments: installments.installmentCount,
    quotedInstallmentCents: installments.installmentCents,
  };
}

/** New material orders have a single school receivable, including card sales. */
export async function receiveNewMaterial(input: {
  database: FinanceDatabase;
  staffUserId: string;
  order: { installments: { id: string; amountCents: number }[] };
  material: ContractMaterialInput;
  payerId: string;
  date: string;
}): Promise<void> {
  const { receivedMethod, installmentCount } = input.material;
  const [line] = input.order.installments;
  if (!receivedMethod || !line) return;
  const cardFee = await soldCardFee(input.database, {
    installmentId: line.id,
    method: receivedMethod,
  });
  await registerPayment({
    database: input.database,
    staffUserId: input.staffUserId,
    values: {
      commandId: randomUUID(),
      payerId: input.payerId,
      date: toDateOnly(input.date),
      method: receivedMethod,
      amountCents: line.amountCents,
      externalInstallments: installmentCount,
      ...(cardFee && { cardFee }),
      allocations: [{ installmentId: line.id, amountCents: line.amountCents }],
    },
  });
}

type SaleInput = {
  database: FinanceDatabase;
  staffUserId: string;
  values: AddContractMaterialInput;
  now: Date;
};
type SaleParties = {
  studentId: string;
  payerId: string;
  link: Pick<Prisma.OrderCreateInput, "contract" | "payer" | "beneficiaries">;
  scheduleAnchor?: { date: string; offset: number };
};

/** Explicit acquisition only; renewal never copies material orders. */
export async function addContractMaterial(
  input: SaleInput,
): Promise<{ orderId: string; contractId: string | null }> {
  const { database, values, staffUserId } = input;
  await lockCreationCommand(database, values.commandId);
  const fingerprint = createHash("sha256").update(JSON.stringify(values)).digest("hex");
  const existing = await findSaleCommand(database, { commandId: values.commandId, fingerprint });
  if (existing) return existing;
  const { studentId, payerId, link, scheduleAnchor } = values.contractId
    ? await contractParties(input, values.contractId)
    : await looseParties(input);
  const settings = await database.financeSettings.findUnique({ where: { id: "singleton" } });
  const data = await materialOrderData({
    database,
    settings,
    material: values.material,
    // A sale posted later may fall due before or after the contract term.
    period: {},
    firstDueDate: values.firstDueDate,
    ...(scheduleAnchor && { scheduleAnchor }),
    staffUserId,
  });
  // After the contract and price checks, so their more specific messages still come first.
  await assertBooksNotSold(database, { studentId, stageIds: values.material.stageIds });
  const order = await database.order.create({
    data: { ...data, ...link },
    include: { installments: true },
  });
  await receiveNewMaterial({
    database,
    staffUserId,
    order,
    payerId,
    material: values.material,
    date: values.firstDueDate,
  });
  await database.materialOrder.update({
    where: { orderId: order.id },
    data: { commandId: values.commandId, commandFingerprint: fingerprint },
  });
  return { orderId: order.id, contractId: order.contractId };
}

async function findSaleCommand(
  database: FinanceDatabase,
  { commandId, fingerprint }: { commandId: string; fingerprint: string },
): Promise<{ orderId: string; contractId: string | null } | null> {
  const existing = await database.materialOrder.findUnique({
    where: { commandId },
    include: { order: { select: { contractId: true, cancelledAt: true } } },
  });
  if (!existing) return null;
  if (existing.commandFingerprint !== fingerprint)
    throw new TRPCError({
      code: "CONFLICT",
      message: "Identidade de aquisição usada com dados diferentes.",
    });
  if (existing.order.cancelledAt)
    throw new TRPCError({
      code: "CONFLICT",
      message: "Esta venda já foi lançada e depois cancelada. Para vender de novo, lance outra.",
    });
  return { orderId: existing.orderId, contractId: existing.order.contractId };
}

/** The contract names the student and the payer, and keeps its list of books up to date. */
async function contractParties(input: SaleInput, contractId: string): Promise<SaleParties> {
  const { database, values } = input;
  const { contract, anchor, monthDistance } = await materialContract(input, contractId);
  await claimPlannedBooks(database, {
    values: { ...values, contractId },
    slots: await database.contractBook.findMany({
      where: { contractId },
      orderBy: { semester: "asc" },
    }),
    // The price agreed in a finished contract no longer binds a sale made today.
    finished:
      contract.endsOn !== null && toDateOnlyString(contract.endsOn) < saoPauloDateOnly(input.now),
  });
  assertFirstDueDate(values, { anchor, monthDistance });
  return {
    studentId: contract.studentId,
    payerId: contract.payerId,
    link: { contract: { connect: { id: contractId } } },
    ...(!values.material.receivedMethod &&
      !values.material.schedule && { scheduleAnchor: { date: anchor, offset: monthDistance } }),
  };
}

/** Without a contract the order itself names the payer and the student. */
async function looseParties(input: SaleInput): Promise<SaleParties> {
  const { database, values, staffUserId } = input;
  const { studentId } = values;
  if (!studentId) throw badRequest("Informe o aluno ou escolha um contrato.");
  await assertBeneficiaryStudentsExist(database, [studentId]);
  const payerId = await resolvePayerId({ database, payer: values.payer, staffUserId });
  const author = { connect: { id: staffUserId } };
  return {
    studentId,
    payerId,
    link: {
      payer: { connect: { id: payerId } },
      beneficiaries: {
        create: {
          student: { connect: { id: studentId } },
          createdBy: author,
          updatedBy: author,
        },
      },
    },
  };
}

async function materialContract(
  { database, values }: SaleInput,
  contractId: string,
): Promise<{
  contract: { studentId: string; payerId: string; endsOn: Date | null };
  anchor: string;
  monthDistance: number;
}> {
  await database.$queryRaw`SELECT id FROM "Contract" WHERE id = ${contractId}::uuid FOR UPDATE`;
  const contract = await database.contract.findFirst({
    where: { id: contractId, deletedAt: null },
    include: {
      orders: {
        where: { kind: "TUITION", deletedAt: null, cancelledAt: null },
        orderBy: { createdAt: "asc" },
        take: 1,
      },
    },
  });
  // A planned schedule has its own dates, so it needs no tuition to follow.
  const own = values.material.schedule ? toDateOnly(values.firstDueDate) : null;
  const first = contract && (materialDueAnchor(contract) ?? own);
  if (!contract || !first) throw badRequest("Contrato indisponível para adquirir material.");
  const anchor = toDateOnlyString(first);
  return { contract, anchor, monthDistance: monthsBetween(anchor, values.firstDueDate) };
}

function assertFirstDueDate(
  values: AddContractMaterialInput,
  { anchor, monthDistance }: { anchor: string; monthDistance: number },
): void {
  // A planned schedule may start on any day; other purchases follow tuition.
  if (values.material.schedule) return;
  if (!values.material.receivedMethod && values.semester === undefined)
    assertMaterialDueDate({ anchor, monthDistance, firstDueDate: values.firstDueDate });
}

function monthIndex(date: string): number {
  return (
    Number(date.slice(0, ISO_YEAR_END_INDEX)) * MONTHS_PER_YEAR +
    Number(date.slice(ISO_MONTH_START_INDEX, ISO_MONTH_END_INDEX))
  );
}

function monthsBetween(from: string, to: string): number {
  return monthIndex(to) - monthIndex(from);
}

function materialDueAnchor(contract: {
  orders: { firstDueDate: Date | null }[];
  startsOn: Date | null;
  scholarshipPct: Prisma.Decimal;
}): Date | null {
  return (
    contract.orders[0]?.firstDueDate ??
    (Number(contract.scholarshipPct) === FULL_SCHOLARSHIP_PCT ? contract.startsOn : null)
  );
}

type PlannedBook = Prisma.ContractBookGetPayload<Prisma.ContractBookDefaultArgs>;

type BookClaim = Pick<AddContractMaterialInput, "semester" | "material"> & { contractId: string };

export async function claimPlannedBooks(
  database: FinanceDatabase,
  {
    values,
    slots,
    finished = false,
  }: {
    values: BookClaim;
    slots: PlannedBook[];
    finished?: boolean;
  },
): Promise<void> {
  if (slots.length === 0 && !values.material.receivedMethod && !values.material.schedule) return;
  const acquired = await database.materialOrder.findMany({
    where: { order: { contractId: values.contractId, deletedAt: null, cancelledAt: null } },
    select: { stageId: true, items: { select: { stageId: true } } },
  });
  const used = new Set(
    acquired.flatMap((row) => [row.stageId, ...row.items.map((item) => item.stageId)]),
  );
  for (const stageId of values.material.stageIds) {
    if (used.has(stageId))
      throw new TRPCError({
        code: "CONFLICT",
        message: "Este livro já foi adquirido neste contrato.",
      });
    await claimPlannedBook(database, { values, slots, stageId, finished });
  }
}

/** Uses the book reserved for this stage, fills an open slot, or reserves a new one. */
async function claimPlannedBook(
  database: FinanceDatabase,
  {
    values,
    slots,
    stageId,
    finished,
  }: { values: BookClaim; slots: PlannedBook[]; stageId: string; finished: boolean },
): Promise<void> {
  const reserved = slots.some((slot) => slot.stageId === stageId || slot.stageId === null);
  if (values.material.schedule && !reserved) {
    slots.push(
      await database.contractBook.create({
        data: {
          contractId: values.contractId,
          semester: (slots.at(-1)?.semester ?? 0) + 1,
          stageId,
          agreedPriceCents: values.material.priceOverrideCents ?? null,
        },
      }),
    );
    return;
  }
  if (slots.length === 0 && values.semester === undefined) return;
  const slot = findPlannedBook(slots, { semester: values.semester, stageId });
  if (!finished) assertAgreedPrice(slot, values.material);
  if (slot.stageId !== null) return;
  slot.stageId = stageId;
  await database.contractBook.update({
    where: { contractId_semester: { contractId: values.contractId, semester: slot.semester } },
    data: { stageId },
  });
}

function findPlannedBook(
  slots: PlannedBook[],
  {
    semester,
    stageId,
  }: {
    semester: number | undefined;
    stageId: string;
  },
): PlannedBook {
  const slot =
    semester === undefined
      ? (slots.find((book) => book.stageId === stageId) ??
        slots.find((book) => book.stageId === null))
      : slots.find(
          (book) =>
            book.semester === semester && (book.stageId === null || book.stageId === stageId),
        );
  if (!slot)
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "Este livro não está previsto nos semestres disponíveis do contrato.",
    });
  return slot;
}

function assertAgreedPrice(slot: PlannedBook, material: ContractMaterialInput): void {
  if (
    slot.agreedPriceCents !== null &&
    (material.priceOverrideCents !== slot.agreedPriceCents || (material.scholarshipPct ?? 0) !== 0)
  )
    throw new TRPCError({ code: "CONFLICT", message: "Confira o valor combinado no contrato." });
}

function assertMaterialDueDate({
  anchor,
  monthDistance,
  firstDueDate,
}: {
  anchor: string;
  monthDistance: number;
  firstDueDate: string;
}): void {
  if (monthDistance < 0 || addCalendarMonths(anchor, monthDistance) !== firstDueDate)
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "O material deve seguir o dia de vencimento do contrato.",
    });
}

const materialOptionsSelect = {
  id: true,
  name: true,
  internalCode: true,
  sequence: true,
  trackId: true,
  track: { select: { name: true, ageGroup: true, productLine: { select: { name: true } } } },
} satisfies Prisma.StageSelect;

export async function contractMaterialOptions(
  database: FinanceDatabase,
): Promise<Prisma.StageGetPayload<{ select: typeof materialOptionsSelect }>[]> {
  return database.stage.findMany({
    where: materialCatalogScope,
    select: materialOptionsSelect,
    orderBy: [{ track: { name: "asc" } }, { sequence: "asc" }],
  });
}
