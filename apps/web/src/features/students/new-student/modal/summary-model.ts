import { missingRegistrationDocuments } from "@lazuli/domain";

import { bookView } from "~/features/contracts/book-rows/book-rows-model";
import type { FormProps } from "~/features/contracts/contract-form-fields";
import { durationFromDates, type ContractFields } from "~/features/contracts/contract-form-model";
import { onTimePlanLabel, setupPlanLabel } from "~/features/contracts/contract-setup-model";
import { formatBRLFromCents as money, formatDateOnlyBR } from "~/lib/format";
import { parseDateBR } from "~/lib/masks";
import { formatMessage } from "../../../../i18n/format-message";
import copyPt from "../../../../i18n/pt";
import type { EnrollmentModel, IntakeStep } from "../new-student-dialog";
import { intakeSaveIssue } from "../new-student-save";
import { validateDados, type AddressFields, type NewStudentFields } from "../reducer";
import { classLine, classNameIn } from "./class-labels";
import type { ContractDraft } from "./contract-draft";

export type Fact = { label: string; value: string; detail?: string | undefined };
export type FactGroup = { title: string; facts: Fact[] };
type TuitionInput = Pick<FormProps, "fields" | "offer" | "preview">;

const SEPARATOR = " · ";
const YEAR_LENGTH = 4;
const join = (...values: (string | undefined | false | null)[]): string =>
  values.filter(Boolean).join(SEPARATOR);

/** Whole years on that day, or null while the date is being typed. */
export function ageInYears(birthDate: string, today: string): number | null {
  const birth = parseDateBR(birthDate);
  if (!birth || birth > today) return null;
  const years = Number(today.slice(0, YEAR_LENGTH)) - Number(birth.slice(0, YEAR_LENGTH));
  return today.slice(YEAR_LENGTH) < birth.slice(YEAR_LENGTH) ? years - 1 : years;
}

function ageText(birthDate: string, today: string): string {
  const age = ageInYears(birthDate, today);
  if (age === null) return "";
  return age === 1 ? "1 ano" : formatMessage(copyPt.formatYearsOld, age);
}

export function payerName(fields: ContractFields): string {
  return (fields.payerMode === "existing" ? fields.payerLabel : fields.payerName).trim();
}

export function monthsText(fields: ContractFields): string {
  const months = durationFromDates(fields);
  if (!Number.isInteger(months) || months < 1) return "";
  return months === 1 ? "1 mês" : formatMessage(copyPt.blocksMonths, months);
}

function termText({ firstDueDate, endsOn }: ContractFields): string {
  return firstDueDate && endsOn ? `${firstDueDate} a ${endsOn}` : copyPt.periodToBeDefined;
}

export function termGist(fields: ContractFields): string {
  const due = fields.billingFirstDueDate ?? fields.firstDueDate;
  return join(termText(fields), due && formatMessage(copyPt.formatFirstDueDate, due));
}

function discountText({ fields, offer }: Pick<TuitionInput, "fields" | "offer">): string {
  if (fields.scholarshipMode === "FULL") return "";
  if (fields.scholarshipMode === "PARTIAL")
    return formatMessage(copyPt.formatScholarship, fields.scholarshipPct || 0);
  const standard = offer?.punctualityDiscountPct?.toLocaleString("pt-BR") ?? "";
  const percent = fields.punctualityDiscountPct.trim() || standard;
  return Number(percent.replace(",", ".")) > 0
    ? formatMessage(copyPt.formatOnTimeDiscount, percent)
    : "";
}

/** The tuition in one line, for when its group is folded and for the trail. */
export function tuitionGist(input: TuitionInput): string {
  return join(setupPlanLabel(input.preview), discountText(input));
}

/** What each month costs after the rules on this line, next to the name of the section. */
export function tuitionOutcome(input: TuitionInput): string {
  const { fields, preview } = input;
  if (fields.scholarshipMode === "FULL") return copyPt.noTuitionWillBeCharged;
  const onTime = onTimePlanLabel(input);
  if (onTime && discountText(input))
    return formatMessage(copyPt.formatWhenPaidByTheDueDate, onTime);
  return preview ? setupPlanLabel(preview) : "";
}

const personDetail = (person: { birth: string; cpf: string; rg: string }): string =>
  join(
    person.birth && formatMessage(copyPt.formatBorn, person.birth),
    person.cpf && `CPF ${person.cpf}`,
    person.rg && `RG ${person.rg}`,
  );

function peopleFacts(fields: NewStudentFields, today: string): Fact[] {
  const facts: Fact[] = [
    {
      label: copyPt.student,
      value: join(fields.fullName.trim() || copyPt.filling, ageText(fields.birthDate, today)),
      detail: join(
        personDetail({ birth: fields.birthDate, cpf: fields.cpf, rg: fields.rg }),
        fields.phone,
        fields.email,
      ),
    },
  ];
  if (fields.guardianName.trim())
    facts.push({
      label: copyPt.guardian,
      value: fields.guardianName.trim(),
      detail: join(
        personDetail({
          birth: fields.guardianBirthDate,
          cpf: fields.guardianCpf,
          rg: fields.guardianRg,
        }),
        fields.guardianPhone,
        fields.guardianEmail,
      ),
    });
  return facts;
}

function isBlank(address: AddressFields): boolean {
  return Object.values(address).every((value) => !value.trim());
}

function addressFact({ address }: NewStudentFields): Fact {
  if (!address || isBlank(address)) return { label: copyPt.address, value: copyPt.blank };
  const street = address.street.trim();
  return {
    label: copyPt.address,
    value: street ? [street, address.number].filter(Boolean).join(", ") : copyPt.withoutTheStreet,
    detail: join(
      street ? "" : address.number && `nº ${address.number}`,
      address.complement,
      address.neighborhood,
      address.city && [address.city, address.state].filter(Boolean).join("/"),
      address.postalCode,
    ),
  };
}

function classFact(model: EnrollmentModel): Fact {
  const label = copyPt.class;
  const { selected, existingEnrollment, waitingPlacement } = model;
  if (existingEnrollment) return { label, value: existingEnrollment.class.portalClassName };
  if (waitingPlacement) return { label, value: copyPt.dependsOnThePlacementTest };
  if (!selected) return { label, value: copyPt.tbd };
  const all = model.options.data?.classes ?? [];
  return {
    label,
    value: classLine(selected, all),
    detail: join(
      selected.teacherName,
      selected.format === "ONLINE" ? copyPt.online : copyPt.inPerson,
      classNameIn(selected, all).mark,
    ),
  };
}

function contractFacts(model: EnrollmentModel, draft: ContractDraft): Fact[] {
  const { fields } = model.contract;
  const installments = draft.preview?.installments ?? [];
  const first = installments[0]?.dueDate;
  const last = installments.at(-1)?.dueDate;
  return [
    { label: copyPt.whoPays, value: payerName(fields) || copyPt.tbd },
    {
      label: copyPt.effectivePeriod,
      value: termText(fields),
      detail: join(
        monthsText(fields),
        fields.agreedOn && formatMessage(copyPt.formatAgreedOn, fields.agreedOn),
      ),
    },
    {
      label: copyPt.tuitionPayments,
      value: setupPlanLabel(draft.preview),
      detail: join(
        discountText({ fields, offer: model.offer.data }),
        first &&
          last &&
          formatMessage(copyPt.formatFromTo2, formatDateOnlyBR(first), formatDateOnlyBR(last)),
        fields.scholarshipMode !== "NONE" && fields.scholarshipAgreement.trim(),
      ),
    },
  ];
}

const bookName = (draft: ContractDraft, stageId: string): string =>
  draft.catalog.stages.find((stage) => stage.id === stageId)?.name ?? copyPt.book;

function bookFacts(draft: ContractDraft): Fact[] {
  const { prices } = draft.catalog;
  if (!prices || draft.books.length === 0) return [{ label: copyPt.books, value: copyPt.noBooks2 }];
  return draft.books.map((book) => {
    const view = bookView(book, { prices, period: draft.period });
    const first = view.lines[0]?.due;
    const last = view.lines.at(-1)?.due;
    const count = view.lines.length;
    const plan =
      count === 1
        ? first && formatMessage(copyPt.formatPayIsDue, formatDateOnlyBR(first))
        : first &&
          last &&
          formatMessage(
            copyPt.formatInstallmentsFromTo,
            count,
            formatDateOnlyBR(first),
            formatDateOnlyBR(last),
          );
    return {
      label: bookName(draft, book.stageId),
      value: money(view.netCents),
      detail:
        view.netCents > 0
          ? join(plan, view.lines.some(({ line }) => !line.method) && copyPt.methodAtPayment)
          : copyPt.fullScholarship,
    };
  });
}

/** The whole registration, by step, as it will be saved. */
export function enrollmentFacts(model: EnrollmentModel, draft: ContractDraft): FactGroup[] {
  const { fields } = model.state;
  return [
    { title: copyPt.people, facts: peopleFacts(fields, model.today) },
    { title: copyPt.address, facts: [addressFact(fields)] },
    { title: copyPt.academics, facts: [classFact(model)] },
    { title: copyPt.contract, facts: contractFacts(model, draft) },
    { title: copyPt.materials, facts: bookFacts(draft) },
  ];
}

/** One line per step of the trail: what was agreed there. */
export function stepOutcome(
  step: IntakeStep,
  { model, draft }: { model: EnrollmentModel; draft: ContractDraft },
): string {
  const { fields } = model.state;
  if (step === "student")
    return join(fields.fullName.trim(), ageText(fields.birthDate, model.today));
  if (step === "pedagogy") return classFact(model).value;
  if (step !== "contract") return "";
  if (model.existingContract) return copyPt.alreadyRegistered;
  const [first, ...others] = draft.books;
  const several = others.length > 0 && formatMessage(copyPt.formatBooks, draft.books.length);
  return join(
    setupPlanLabel(draft.preview),
    several || (first ? bookName(draft, first.stageId) : copyPt.noBooks2),
  );
}

/** What stops the registration now, each problem once and in the order of the steps. */
export function blockersOf(model: EnrollmentModel, draft: ContractDraft): string[] {
  const issue = intakeSaveIssue({
    blockedLead: model.blockedLead,
    entryPeriod: model.entryPeriod,
    selectedId: model.selectedId,
    optionsFetching: model.options.isFetching && !model.options.data,
    selected: Boolean(model.selected),
    stageId: model.stageId,
    waitingPlacement: model.waitingPlacement,
  });
  return [
    ...new Set([
      ...Object.values(validateDados(model.state.fields, model.today)),
      ...(issue ? [issue] : []),
      ...(model.existingContract ? [] : draft.problems()),
    ]),
  ];
}

export type Later = { id: string; label: string; detail: string };

/** Papers still to be sent, in one sentence: the list itself is already in the rail. */
export function missingDocumentsText(model: EnrollmentModel): string {
  const missing = missingRegistrationDocuments(
    model.minor,
    (model.documents.query.data?.files ?? []).map((file) => file.kind),
  ).length;
  if (missing === 0) return "";
  return missing === 1
    ? copyPt.text1DocumentIsMissingAndCanBeSentLater
    : formatMessage(copyPt.formatDocumentsAreMissingAndCanBeSentLater, missing);
}

/** What can wait: none of these stops the registration. */
export function pendingLater(model: EnrollmentModel): Later[] {
  const items: Later[] = [];
  if (!model.selected && !model.existingEnrollment && !model.waitingPlacement)
    items.push({
      id: "class",
      label: copyPt.classNotChosenYet,
      detail: copyPt.itCanBeSetLaterOnTheStudentPage,
    });
  const { address } = model.state.fields;
  if (!address?.street.trim())
    items.push({
      id: "address",
      label:
        address && !isBlank(address) ? copyPt.addressWithoutTheStreet : copyPt.addressLeftBlank,
      detail: copyPt.itAppearsInTheContractOnceFilledIn,
    });
  return items;
}
