import { randomUUID } from "node:crypto";
import type { FinanceSettings, Prisma } from "@lazuli/db";
import { settleRegistrations } from "@lazuli/db/registrations";
import { nearestContractUnits, priceAfterDiscountCents } from "@lazuli/domain";
import { follows, lastDay, overlap } from "@lazuli/domain/registration-dates";
import { sameFacts, stayOutside } from "@lazuli/domain/student-ledger";
import type { LedgerEnrollment, LedgerSheet, StudentLedger } from "@lazuli/validators";
import { badRequest, conflict } from "../../trpc/errors.js";
import { termsBase, termsOn } from "./student-ledger-charge.js";
import type { LedgerContext } from "./student-ledger-context.js";
import type { Facts } from "./student-ledger-facts.js";
import {
  assertAlone,
  assertApart,
  forgetRenewal,
  freeFromUndone,
  recordEnrollment,
} from "./student-ledger-registration.js";
import { writeRisk } from "./student-ledger-risk.js";
import type { WrittenSheet } from "./student-ledger-sheet-record.js";
import { percentOf, termsProblem } from "./student-ledger-terms.js";
import { toDateOnly } from "./shared.js";

type Known = Facts & Pick<StudentLedger, "details">;
type Prior = Prisma.ContractGetPayload<Record<string, never>>;
type Terms = LedgerEnrollment["rules"][number]["terms"];
const IN_TERM = "IN_TERM";
const NO_REASON = "Motivo não informado";
const ISO_DATE_LENGTH = 10;
const dayOf = (date: Date): string => date.toISOString().slice(0, ISO_DATE_LENGTH);

/** The late fee column has no empty value, so none agreed is stored, and read, as zero. */
export function sheetAsStored(
  enrollments: LedgerEnrollment[],
  sheet: LedgerSheet | undefined,
): LedgerEnrollment[] {
  return enrollments.map((row) =>
    row.id === sheet?.enrollmentId
      ? {
          ...row,
          rules: row.rules.map(({ from, terms }) => ({
            from,
            terms: { ...terms, lateFee: terms.lateFee ?? 0 },
          })),
        }
      : row,
  );
}

type Period = Pick<LedgerEnrollment, "start" | "end">;
function assertInside(
  { name, from }: LedgerEnrollment["classes"][number],
  { start, end }: Period,
): void {
  const outside = stayOutside({ name, from }, { start, end });
  if (outside) throw badRequest(outside.message);
}

function assertClasses(enrollment: LedgerEnrollment, today: string): void {
  for (const stay of enrollment.classes) {
    assertInside(stay, enrollment);
    const { name, from, to } = stay;
    if (to !== null && (to < from || to > today))
      throw badRequest(`Confira a saída da turma ${name}: ela é depois da entrada e até hoje.`);
  }
}

function assertOrder({ enrollmentId, order = [] }: LedgerSheet, charges: Facts["charges"]): void {
  const own = new Set(
    charges
      .filter((row) => row.kind !== "TUITION" && row.enrollmentId === enrollmentId)
      .map(({ id }) => id),
  );
  if (new Set(order).size < order.length || order.some((id) => !own.has(id)))
    throw badRequest("A ordem dos livros e da taxa mudou. Atualize a página e tente de novo.");
}

function assertSheet(
  { sheet, closing, today }: LedgerContext & { sheet: LedgerSheet },
  { now, wanted }: { now: Known; wanted: Facts },
): LedgerEnrollment {
  const enrollment = wanted.enrollments.find(({ id }) => id === sheet.enrollmentId);
  if (!enrollment || now.enrollments.some(({ id }) => id === sheet.enrollmentId))
    throw badRequest("A matrícula nova não veio completa. Atualize a página e tente de novo.");
  const { agreed, contractId, start, end, endedOn, rules } = enrollment;
  if (agreed !== (contractId !== null) || (agreed && rules.length !== 1))
    throw badRequest("O contrato da matrícula nova não veio completo. Atualize a página.");
  if (end < start) throw badRequest("O fim da matrícula é antes do início. Confira as datas.");
  if (endedOn)
    throw badRequest("Salve a matrícula primeiro e depois encerre, informando o último dia.");
  if (closing && sheet.move)
    throw badRequest(
      "Para encerrar a matrícula atual hoje, coloque a turma nova como entrada, e não como mudança de turma.",
    );
  assertClasses(enrollment, today);
  assertOrder(sheet, wanted.charges);
  return enrollment;
}

/** The ids come from the page; one undone before is brought back, and any other is a mistake. */
async function wasUndone(
  { database, studentId }: LedgerContext,
  { id, contractId }: LedgerEnrollment,
): Promise<boolean> {
  const where = { deletedAt: {} };
  const registration = await database.registration.findFirst({ where: { ...where, id } });
  const contract =
    contractId === null
      ? null
      : await database.contract.findFirst({ where: { ...where, id: contractId } });
  const rows = [registration, contract].filter((row) => row !== null);
  if (rows.length === 0) return false;
  const complete = registration !== null && (contract?.registrationId ?? id) === id;
  if (!complete || rows.some((row) => row.studentId !== studentId || row.deletedAt === null))
    throw conflict("Esta matrícula já foi salva. Atualize a página para ver como ficou.");
  return true;
}

async function assertNotRenewed(
  { database, studentId, sheet }: LedgerContext,
  { contractId, renewedFromId }: { contractId: string | null; renewedFromId: string | null },
): Promise<void> {
  // The one being written may have been renewed before without its contract.
  const other = sheet && { id: { not: sheet.enrollmentId } };
  const renewals =
    (renewedFromId
      ? await database.registration.count({ where: { studentId, renewedFromId, ...other } })
      : 0) +
    (contractId
      ? await database.contract.count({ where: { renewedFromId: contractId, terminatedAt: null } })
      : 0);
  if (renewals > 0)
    throw conflict("Esta matrícula já foi renovada. Atualize a página e confira a renovação.");
}

/** The enrollment being renewed, with its contract; two renewals of it would be a mistake. */
async function priorOf(
  context: LedgerContext,
  { now, renews }: { now: Known; renews: string | undefined },
): Promise<{ prior: Prior | null; renewedFromId: string | null }> {
  if (renews === undefined) return { prior: null, renewedFromId: null };
  const { database, studentId } = context;
  const enrollment = now.enrollments.find(({ id }) => id === renews);
  if (!enrollment) throw badRequest("A matrícula renovada não existe mais. Atualize a página.");
  await recordEnrollment(context, enrollment);
  const { contractId } = enrollment;
  // A contract from before enrollments existed only gets its own once something is written.
  if (contractId) await settleRegistrations(database, [studentId]);
  const prior = contractId
    ? await database.contract.findUnique({ where: { id: contractId } })
    : null;
  const renewedFromId = contractId ? (prior?.registrationId ?? null) : renews;
  await assertNotRenewed(context, { contractId, renewedFromId });
  return { prior, renewedFromId };
}

/** The percentage already agreed somewhere wins over the one worked out from the money. */
function rateOf(
  input: { cents: number | null; base: number; known: (number | null)[] },
  inMoney: (pct: number) => number | null,
): number | null {
  const { cents, base, known } = input;
  if (cents === null) return null;
  return known.find((pct) => pct !== null && inMoney(pct) === cents) ?? percentOf(cents, base);
}

function assertTerms(terms: Terms, monthly: number | null): void {
  const { discount, interest, punctuality } = terms;
  if (!monthly && (interest || punctuality))
    throw badRequest("Informe a mensalidade para combinar juros ou desconto em dia.");
  if (!monthly && discount) throw badRequest("Informe a mensalidade para combinar desconto.");
  const problem = termsProblem({ cents: monthly ?? 0, terms });
  if (problem) throw badRequest(`Mensalidade: ${problem}`);
}

/** Null while the school has not filled its settings in; what was typed is agreed all the same. */
type School = FinanceSettings | null;
function termsData(
  { terms, monthly }: { terms: Terms; monthly: number | null },
  { school, prior }: { school: School; prior: Prior | null },
): Partial<Prisma.ContractUncheckedCreateInput> {
  const { discount: discountCents, interest, punctuality, lateFee } = terms;
  assertTerms(terms, monthly);
  const base = termsBase(monthly ?? 0, discountCents);
  const inMoney = (interestPct: number | null, punctualityPct: number | null): Terms =>
    termsOn(monthly, { lateFeeCents: null, discountCents, interestPct, punctualityPct });
  const known = (
    name: "interestRatePctMonthly" | "punctualityDiscountPct" | "standardPunctualityDiscountPct",
  ): number | null => {
    const value = prior?.[name];
    return value ? value.toNumber() : null;
  };
  const standard = known("standardPunctualityDiscountPct");
  const punctualityDiscountPct = rateOf(
    {
      cents: punctuality,
      base,
      known: [
        known("punctualityDiscountPct"),
        standard,
        school?.punctualityDiscountPct.toNumber() ?? null,
      ],
    },
    (pct) => inMoney(null, pct).punctuality,
  );
  return {
    fixedLateFeeCents: lateFee ?? 0,
    fixedDiscountCents: discountCents,
    interestRatePctMonthly: rateOf(
      {
        cents: interest,
        base,
        known: [
          known("interestRatePctMonthly"),
          school?.interestRatePctMonthly?.toNumber() ?? null,
        ],
      },
      (pct) => inMoney(pct, null).interest,
    ),
    punctualityDiscountPct,
    standardPunctualityDiscountPct: punctualityDiscountPct,
  };
}

const WHOLE_PCT = 100;
/** Without a scholarship the monthly amount is the full one; with it, the two have to agree. */
function priceData(
  monthly: number | null,
  scholarship: LedgerSheet["scholarship"],
): Partial<Prisma.ContractUncheckedCreateInput> {
  if (!scholarship) {
    if (!monthly)
      throw badRequest(
        "Informe a mensalidade do contrato. Se ela ainda não foi combinada, salve sem o contrato e complete depois.",
      );
    return { monthlyAmountCents: monthly, baseMonthlyAmountCents: monthly };
  }
  const charged = priceAfterDiscountCents(scholarship.monthly, scholarship.pct);
  if (charged !== (monthly ?? 0))
    throw badRequest("A mensalidade não bate com a bolsa. Confira os dois valores.");
  if (charged === 0 && scholarship.pct < WHOLE_PCT)
    throw badRequest(
      "Com esta bolsa não sobra nada da mensalidade. Use 100% ou diminua a porcentagem.",
    );
  return {
    monthlyAmountCents: charged,
    baseMonthlyAmountCents: scholarship.monthly,
    scholarshipPct: scholarship.pct,
    scholarshipAgreement: scholarship.agreement || NO_REASON,
  };
}

type References = Pick<
  Prisma.ContractUncheckedCreateInput,
  "tuitionCeilingCents" | "maximumDiscountPct" | "cancellationFeePct"
>;
const cancellationFeeOf = (school: School, prior: Prior | null): Prior["cancellationFeePct"] =>
  (prior ? prior.cancellationFeePct : school?.cancellationFeePct) ?? null;
/**
 * Reference prices only warn, so a renewal keeps the ones it was agreed by. The database wants the
 * first two; with nobody to say them, they are the ones that never warn about this contract.
 */
function referencesOf(
  { school, prior }: { school: School; prior: Prior | null },
  fullMonthly: number,
): References {
  return {
    tuitionCeilingCents: prior?.tuitionCeilingCents ?? school?.tuitionCeilingCents ?? fullMonthly,
    maximumDiscountPct: prior?.maximumDiscountPct ?? school?.maximumDiscountPct ?? WHOLE_PCT,
    cancellationFeePct: cancellationFeeOf(school, prior),
  };
}

function plannedIn({
  plannedBooks: planned = [],
}: LedgerSheet): NonNullable<LedgerSheet["plannedBooks"]> {
  if (new Set(planned.map(({ stageId }) => stageId)).size < planned.length)
    throw badRequest("O mesmo livro aparece duas vezes no contrato.");
  return planned;
}

async function createContract(
  context: LedgerContext,
  input: { enrollment: Agreed; sheet: LedgerSheet; prior: Prior | null; payerId: string | null },
): Promise<void> {
  const { database, studentId, commandId } = context;
  const { enrollment, sheet, prior, payerId } = input;
  const { id, contractId, start, end, monthly, byTotal = false, rules } = enrollment;
  if (!payerId) throw badRequest("Escolha quem paga esta matrícula e salve de novo.");
  const school = await database.financeSettings.findUnique({ where: { id: "singleton" } });
  const planned = plannedIn(sheet);
  await database.contract.create({
    data: {
      id: contractId,
      registrationId: id,
      commandId,
      commandFingerprint: `student-ledger:${commandId}`,
      renewedFromId: prior?.id ?? null,
      payerId,
      studentId,
      agreedOn: toDateOnly(sheet.agreedOn),
      startsOn: toDateOnly(start),
      endsOn: toDateOnly(end),
      durationMonths: end > start ? nearestContractUnits({ start, end }) : 1,
      pricedByTotal: byTotal,
      ...priceData(monthly, sheet.scholarship),
      ...referencesOf({ school, prior }, sheet.scholarship?.monthly ?? monthly ?? 0),
      ...termsData({ terms: rules[0]!.terms, monthly }, { school, prior }),
      plannedBooks: {
        create: planned.map(({ stageId, semester, cents }, index) => ({
          semester: index + 1,
          stageId,
          acquisitionSemester: semester,
          agreedPriceCents: cents,
        })),
      },
    },
  });
}

/**
 * Two enrollments at the same time leave no certainty of whose a class is. The preview says it, so
 * the classes around the new one are held where they are shown.
 */
async function pinClasses(
  context: LedgerContext,
  { enrollment, wanted }: { enrollment: LedgerEnrollment; wanted: Facts },
): Promise<WrittenSheet["pins"]> {
  const { database, studentId } = context;
  const term = { id: enrollment.id, start: enrollment.start, end: enrollment.end };
  const stays = await database.enrollment.findMany({
    where: { studentId },
    select: { id: true, entryDate: true, exitDate: true, class: { select: { semester: true } } },
  });
  const around = new Set(
    stays
      .filter(({ id, entryDate, exitDate, class: { semester } }) => {
        const start = dayOf(entryDate);
        const end = lastDay({
          endsOn: semester ? dayOf(semester.endDate) : null,
          endedOn: exitDate && dayOf(exitDate),
        });
        const stay = { id, start, end: end === null || end < start ? start : end };
        return overlap(term, stay) && !follows(stay, term);
      })
      .map(({ id }) => id),
  );
  const pins: WrittenSheet["pins"] = [];
  for (const row of wanted.enrollments) {
    const held = row.classes.filter(({ id }) => around.has(id));
    if (row.id === enrollment.id || held.length === 0) continue;
    await recordEnrollment(context, row);
    for (const { id: enrollmentId } of held) {
      const link = { registrationId: row.id, enrollmentId };
      const key = { registrationId_enrollmentId: link };
      const known = await database.registrationEnrollment.findUnique({ where: key });
      if (known && known.backfillReason === null) continue;
      await database.registrationEnrollment.upsert({
        where: key,
        create: link,
        update: { backfillReason: null },
      });
      pins.push({ ...link, reason: known?.backfillReason ?? IN_TERM });
    }
  }
  return pins;
}

/** With a contract, a class that came by itself could leave with it: held, it stays in both ways. */
async function holdClasses(
  { database }: LedgerContext,
  registrationId: string,
): Promise<WrittenSheet["pins"]> {
  const where = { registrationId, backfillReason: { not: null } };
  const links = await database.registrationEnrollment.findMany({
    where,
    select: { enrollmentId: true, backfillReason: true },
  });
  await database.registrationEnrollment.updateMany({ where, data: { backfillReason: null } });
  return links.map(({ enrollmentId, backfillReason }) => ({
    registrationId,
    enrollmentId,
    reason: backfillReason ?? IN_TERM,
  }));
}

type Agreed = LedgerEnrollment & { contractId: string };
function agreedEnrollment(wanted: Facts, known: LedgerEnrollment): Agreed {
  const enrollment = wanted.enrollments.find(({ id }) => id === known.id);
  if (known.contractId || known.agreed)
    throw conflict("Esta matrícula já tem contrato. Atualize a página para ver como ficou.");
  const contractId = enrollment?.contractId;
  if (!enrollment || !contractId || !enrollment.agreed || enrollment.rules.length !== 1)
    throw badRequest("O contrato desta matrícula não veio completo. Atualize a página.");
  if (known.endedOn)
    throw badRequest("Esta matrícula já foi encerrada. Desfaça o encerramento para combinar.");
  return { ...enrollment, contractId };
}

/** Only the period and what is agreed may be other than on record. */
function assertOnlyAgreed(enrollment: Agreed, known: LedgerEnrollment): void {
  if (enrollment.end < enrollment.start)
    throw badRequest("O fim da matrícula é antes do início. Confira as datas.");
  if (
    !sameFacts(enrollment.classes, known.classes) ||
    !sameFacts(enrollment.credits, known.credits) ||
    enrollment.risk !== known.risk ||
    enrollment.endedOn
  )
    throw conflict("Esta matrícula mudou. Atualize a página e combine de novo.");
  for (const stay of enrollment.classes) assertInside(stay, enrollment);
}

/** A new contract, or the one undone before brought back. */
async function putContract(
  context: LedgerContext,
  input: { enrollment: Agreed; sheet: LedgerSheet; prior: Prior | null; payerId: string | null },
): Promise<void> {
  const { database, studentId } = context;
  const { id: registrationId, contractId } = input.enrollment;
  await freeFromUndone(context, { registrationId, contractId });
  const undone = await database.contract.findFirst({ where: { id: contractId, deletedAt: {} } });
  if (!undone) await createContract(context, input);
  else if (
    undone.studentId === studentId &&
    undone.deletedAt !== null &&
    (undone.registrationId ?? registrationId) === registrationId
  )
    await database.contract.update({
      where: { id: contractId, deletedAt: {} },
      data: { deletedAt: null, registrationId },
    });
  else throw conflict("Este contrato já foi salvo. Atualize a página para ver como ficou.");
}

/**
 * The first contract of an enrollment that has none. The contract says the period from then on, and
 * what is on record of the enrollment, its classes and its books stays as it is: undoing takes away
 * only the contract and its tuition, and the period of before is back.
 */
async function writeAgreement(
  context: LedgerContext,
  {
    now,
    wanted,
    known,
    sheet,
  }: { now: Known; wanted: Facts; known: LedgerEnrollment; sheet: LedgerSheet },
): Promise<void> {
  const { database, studentId } = context;
  const enrollment = agreedEnrollment(wanted, known);
  assertOnlyAgreed(enrollment, known);
  assertApart({ before: known, after: enrollment }, { now, wanted });
  if (sheet.move ?? context.closing)
    throw badRequest("Combine as mensalidades primeiro e depois renove ou encerre.");
  const { prior } = await priorOf(context, { now, renews: sheet.renews });
  await recordEnrollment(context, known);
  const pins = await holdClasses(context, known.id);
  // The corrected period goes only on the contract, which every reader asks first. The registration
  // keeps its own on purpose: undoing the contract gives back exactly the period it had.
  const payerId = context.payerId ?? now.details.payer?.id ?? null;
  await putContract(context, { enrollment, sheet, prior, payerId });
  context.written = {
    input: sheet,
    contractId: enrollment.contractId,
    onlyContract: true,
    onlyClass: false,
    payerId,
    moveId: randomUUID(),
    entryActionId: null,
    leftProgressId: null,
    stays: [],
    pins,
    status: null,
  };
  await settleRegistrations(database, [studentId]);
}

/**
 * The first class of an enrollment that has none, with or without a contract. It is entered once
 * the charges are written, like the ones of a new enrollment, and nothing else changes here.
 */
async function writeFirstClass(
  context: LedgerContext,
  {
    wanted,
    known,
    enrollment,
  }: { wanted: Facts; known: LedgerEnrollment; enrollment: LedgerEnrollment },
): Promise<void> {
  const { database, studentId, sheet, closing } = context;
  if (!sheet || (sheet.renews ?? sheet.move ?? closing))
    throw badRequest("Escolha a turma primeiro e depois faça as outras mudanças.");
  if (known.endedOn)
    throw badRequest("Esta matrícula já foi encerrada. Desfaça o encerramento para pôr a turma.");
  if (known.classes.length > 0 || !sameFacts({ ...enrollment, classes: [] }, known))
    throw conflict("Esta matrícula mudou. Atualize a página e escolha a turma de novo.");
  for (const stay of enrollment.classes) assertInside(stay, enrollment);
  // A contract from before enrollments existed has none on record for the class to belong to.
  await settleRegistrations(database, [studentId]);
  context.written = {
    input: sheet,
    contractId: null,
    onlyContract: false,
    onlyClass: true,
    payerId: null,
    moveId: randomUUID(),
    entryActionId: null,
    leftProgressId: null,
    stays: [],
    pins: await pinClasses(context, { enrollment, wanted }),
    status: null,
  };
}

/** The enrollment and its contract as rows: new ones, or the ones undone before brought back. */
async function putEnrollment(
  context: LedgerContext,
  input: {
    enrollment: LedgerEnrollment;
    sheet: LedgerSheet;
    prior: Prior | null;
    renewedFromId: string | null;
    payerId: string | null;
  },
): Promise<void> {
  const { database, studentId, actor } = context;
  const { enrollment, sheet, prior, renewedFromId, payerId } = input;
  const { id, contractId, start, end } = enrollment;
  if (await wasUndone(context, enrollment)) {
    await database.registration.update({
      where: { id, deletedAt: {} },
      data: { deletedAt: null, updatedById: actor.id },
    });
    if (contractId)
      await database.contract.update({
        where: { id: contractId, deletedAt: {} },
        data: { deletedAt: null },
      });
    return;
  }
  await database.registration.create({
    data: {
      id,
      studentId,
      startsOn: toDateOnly(start),
      endsOn: toDateOnly(end),
      renewedFromId,
      createdById: actor.id,
      updatedById: actor.id,
    },
  });
  if (contractId)
    await createContract(context, {
      enrollment: { ...enrollment, contractId },
      sheet,
      prior,
      payerId,
    });
}

/** The new enrollment and its contract, before the charges and the money that belong to them. */
export async function writeSheet(
  context: LedgerContext,
  { now, wanted }: { now: Known; wanted: Facts },
): Promise<boolean> {
  const { database, studentId, sheet } = context;
  if (!sheet) return false;
  const known = now.enrollments.find(({ id }) => id === sheet.enrollmentId);
  const same = wanted.enrollments.find(({ id }) => id === known?.id);
  if (
    known &&
    same?.contractId === known.contractId &&
    same.classes.length > known.classes.length
  ) {
    await writeFirstClass(context, { wanted, known, enrollment: same });
    return true;
  }
  if (known) {
    await writeAgreement(context, { now, wanted, known, sheet });
    return true;
  }
  const enrollment = assertSheet({ ...context, sheet }, { now, wanted });
  const { prior, renewedFromId } = await priorOf(context, { now, renews: sheet.renews });
  assertAlone(enrollment, { now, wanted });
  const payerId = context.payerId ?? now.details.payer?.id ?? null;
  await putEnrollment(context, { enrollment, sheet, prior, renewedFromId, payerId });
  context.written = {
    input: sheet,
    contractId: enrollment.contractId,
    onlyContract: false,
    onlyClass: false,
    payerId,
    moveId: randomUUID(),
    entryActionId: null,
    leftProgressId: null,
    stays: [],
    pins: await pinClasses(context, { enrollment, wanted }),
    status: null,
  };
  await settleRegistrations(database, [studentId]);
  return true;
}

/** Undoing would take away something that came after and belongs to the enrollment. */
export async function assertUnused(
  context: LedgerContext,
  { wanted, soldOrderIds }: { wanted: Facts; soldOrderIds: string[] },
): Promise<void> {
  for (const { sheet } of context.undoing)
    // The class itself says what stands in its way, when it leaves.
    if (sheet && !sheet.onlyClass)
      await assertSheetUnused(context, { sheet, wanted, soldOrderIds });
}

async function assertSheetUnused(
  { database, studentId, undoing }: LedgerContext,
  { sheet, wanted, soldOrderIds }: { sheet: WrittenSheet; wanted: Facts; soldOrderIds: string[] },
): Promise<void> {
  const { contractId, input, onlyContract } = sheet;
  const id = input.enrollmentId;
  const undone = undoing.map((row) => row.sheet?.input.enrollmentId);
  const later = await database.registration.findFirst({
    where: {
      studentId,
      renewedFromId: id,
      id: { notIn: undone.filter((row) => row !== undefined) },
    },
    select: { id: true },
  });
  if (later)
    throw conflict("Esta matrícula já foi renovada. Desfaça a renovação antes de desfazer esta.");
  // A free book has no charge to tell of it.
  const freeBooks = await database.order.count({
    where: {
      OR: [
        ...(onlyContract ? [] : [{ registrationId: id }]),
        ...(contractId ? [{ contractId }] : []),
      ],
      kind: "MATERIAL",
      cancelledAt: null,
      id: { notIn: soldOrderIds },
      installments: { none: { deletedAt: null } },
    },
  });
  const left = wanted.charges.flatMap((row) => (row.enrollmentId === id ? [row.id] : []));
  // What the enrollment had before its contract is still there without it.
  const charged = onlyContract
    ? await database.installment.count({ where: { id: { in: left }, order: { contractId } } })
    : left.length;
  if (freeBooks > 0 || charged > 0)
    throw conflict(
      "Esta matrícula recebeu cobranças ou livros depois. Desfaça essas alterações primeiro ou volte para antes desta.",
    );
  if (!contractId) return;
  const ended = await database.contract.count({
    where: { id: contractId, terminatedAt: { not: null } },
  });
  if (ended > 0 && !undoing.some(({ closed }) => closed?.record.contractId === contractId))
    throw conflict("Esta matrícula foi encerrada depois. Desfaça o encerramento primeiro.");
}

async function returnPins({ database }: LedgerContext, pins: WrittenSheet["pins"]): Promise<void> {
  for (const { reason, ...link } of pins)
    await database.registrationEnrollment.updateMany({
      where: { ...link, backfillReason: null },
      data: { backfillReason: reason },
    });
}

/** Only the first class leaves; the enrollment was already there. */
async function dropClass(context: LedgerContext, sheet: WrittenSheet): Promise<void> {
  const enrollmentId = { in: sheet.stays.map(({ stayId }) => stayId) };
  await context.database.registrationEnrollment.deleteMany({
    where: { registrationId: sheet.input.enrollmentId, enrollmentId },
  });
  await returnPins(context, sheet.pins);
}

async function dropContract(
  { database, now }: LedgerContext,
  { contractId }: WrittenSheet,
): Promise<void> {
  if (contractId)
    await database.contract.update({ where: { id: contractId }, data: { deletedAt: now } });
}

async function dropEnrollment(context: LedgerContext, sheet: WrittenSheet): Promise<void> {
  const { database, studentId, actor, now } = context;
  const id = sheet.input.enrollmentId;
  const risky = await database.registration.count({ where: { id, studentId, risk: true } });
  if (risky > 0) await writeRisk(context, { id, active: false, why: undefined });
  await database.registrationEnrollment.deleteMany({ where: { registrationId: id } });
  await dropContract(context, sheet);
  await database.registration.updateMany({
    where: { id, studentId },
    data: { deletedAt: now, updatedById: actor.id },
  });
  await returnPins(context, sheet.pins);
}

/** The last thing to leave when an enrollment is undone: nothing points to it any more. */
export async function dropAgreements(context: LedgerContext): Promise<void> {
  const { database, studentId, undoing } = context;
  for (const { sheet } of undoing) {
    if (!sheet) continue;
    if (sheet.onlyClass) await dropClass(context, sheet);
    else if (sheet.onlyContract) {
      await dropContract(context, sheet);
      if (sheet.input.renews) await forgetRenewal(context, sheet.input.enrollmentId);
      // Once it had a contract, an enrollment made from its class no longer finds the class alone.
      const byHand = await database.registration.count({
        where: { id: sheet.input.enrollmentId, backfillReason: null },
      });
      if (byHand > 0) await returnPins(context, sheet.pins);
    } else await dropEnrollment(context, sheet);
  }
  if (undoing.some(({ sheet }) => sheet)) await settleRegistrations(database, [studentId]);
}
