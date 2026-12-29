import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import { useState, type ReactElement } from "react";
import { ChevronDown } from "lucide-react";
import type { RouterOutputs } from "@lazuli/api";
import { materialPaymentLabel } from "~/features/contracts/material-payment-label";
import motion from "~/features/catalog-blocks/motion.module.css";
import { formatBRLFromCents as money, formatDateOnlyBR } from "~/lib/format";
import { ContractInstallments } from "./contract-installments";
import { invoiceTotals } from "./contract-totals";
import { contractPeriod, monthlyDueLabel } from "./finance-contract-dates";
import styles from "./contract-conditions.module.css";

export type FinanceContract = RouterOutputs["finance"]["studentSummary"]["contracts"][number];
export type FinanceSchedule = FinanceContract["schedules"][number];
const FULL_SCHOLARSHIP_PCT = 100;

/** What was agreed: the terms, each item with its price, and a total that closes with the charges. */
export function ContractConditions({ contract }: { contract: FinanceContract }): ReactElement {
  const rows = contract.schedules.toSorted(
    (left, right) => Number(right.kind === "TUITION") - Number(left.kind === "TUITION"),
  );
  const totals = invoiceTotals(rows, contract);
  const terms = [
    [copyPt.effectivePeriod, contractPeriod(contract)],
    [copyPt.dueDate, monthlyDueLabel(contract)],
    [copyPt.payer, contract.payerName],
    [copyPt.punctuality, punctuality(contract)],
  ] as const;
  return (
    <div className={styles.conditions}>
      <dl className={styles.terms} aria-label={copyPt.contractConditions}>
        {terms.map(([term, value]) => (
          <div key={term}>
            <dt>{term}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      <ul className={styles.items} aria-label={copyPt.contractItems}>
        {rows.map((item) => (
          <Item
            key={item.id}
            item={item}
            name={
              item.kind === "TUITION" && isByTotal(contract) ? copyPt.installments : itemName(item)
            }
            payerName={contract.payerName}
          />
        ))}
        <Adjustment label={copyPt.cardFees} cents={-totals.fee} />
        <Adjustment label={copyPt.settingsInTheCollections} cents={totals.adjustments} />
        <li>
          <div className={styles.line}>
            <span>
              {totals.fee === 0 && totals.adjustments === 0
                ? copyPt.contractTotal
                : copyPt.contractAdjustedTotal}
            </span>
            <span className={styles.lineTerms}>
              {formatMessage(
                copyPt.formatContractReceived,
                money(totals.received),
                money(totals.balance),
              )}
            </span>
            <span className={styles.amount}>{money(totals.received + totals.balance)}</span>
          </div>
        </li>
      </ul>
      <ContractNotes contract={contract} />
    </div>
  );
}

/** By the total of the course, the percentage is over an average that nobody agreed. */
const isByTotal = ({ draftTerms }: FinanceContract): boolean =>
  Boolean(draftTerms?.tuitionSchedule);
function punctuality(contract: FinanceContract): string {
  const { draftTerms, punctualityDiscountPct: percent } = contract;
  if (percent > 0 && draftTerms && isByTotal(contract)) {
    const { nominalMonthlyCents, fixedDiscountCents = 0, onTimeMonthlyCents } = draftTerms;
    const cents = (nominalMonthlyCents ?? 0) - fixedDiscountCents - (onTimeMonthlyCents ?? 0);
    return formatMessage(copyPt.formatDiscountPerInstallment, money(cents));
  }
  return percent > 0
    ? `${percent.toLocaleString("pt-BR")}${copyPt.percentDiscountMonthlyPaymentsPaidUpDueDate}`.replace(
        /\.$/u,
        "",
      )
    : copyPt.noPunctualityDiscount;
}

function Item({
  item,
  name,
  payerName,
}: {
  item: FinanceSchedule;
  name: string;
  payerName: string;
}): ReactElement {
  const [open, setOpen] = useState(false);
  const [visited, setVisited] = useState(false);
  const amount = itemAmount(item);
  const listPrice = item.material?.listPriceCents ?? 0;
  const panel = `contract-item-${item.id}`;
  return (
    <li>
      <div className={styles.line}>
        <div>
          {item.kind === "TUITION" ? (
            <button
              type="button"
              className={styles.toggle}
              aria-expanded={open}
              aria-controls={panel}
              onClick={() => {
                setOpen(!open);
                setVisited(true);
              }}
            >
              {name} <ChevronDown aria-hidden="true" className={motion.chevron} />
            </button>
          ) : (
            name
          )}
          <ItemNote item={item} />
        </div>
        <ItemTerms item={item} />
        <div className={styles.amount}>
          {listPrice > amount && (
            <s aria-label={formatMessage(copyPt.formatFullPriceOfMaterials, money(listPrice))}>
              {money(listPrice)}
            </s>
          )}
          {money(amount)}
        </div>
      </div>
      {item.kind === "TUITION" && (
        <div id={panel} className={motion.expand} data-open={open} inert={!open}>
          <div>{visited && <ContractInstallments orderId={item.id} payerName={payerName} />}</div>
        </div>
      )}
    </li>
  );
}

/** What the price line cannot say: the books one sale groups, and what is late. */
function ItemNote({ item }: { item: FinanceSchedule }): ReactElement {
  const { overdueCount } = item.collection;
  const books = item.material?.items ?? [];
  return (
    <>
      {books.length > 1 && (
        <p className={styles.note}>{books.map((book) => book.name).join(", ")}</p>
      )}
      {overdueCount > 0 && (
        <p className={styles.note} data-overdue>
          {overdueCount === 1
            ? copyPt.oneOverdueInstallment
            : formatMessage(copyPt.formatOverdueInstallments, overdueCount)}
        </p>
      )}
    </>
  );
}

/** How much of the item is settled, in the words the charges use. */
function settledLabel({ kind, collection }: FinanceSchedule): string {
  const { paidCount, waivedCount, count, balanceCents, receivedCents } = collection;
  return [
    paidCount > 0 && balanceCents === 0 && copyPt.paidInFull,
    paidCount > 0 && balanceCents > 0 && formatMessage(copyPt.formatPaidOfCount, paidCount, count),
    kind !== "TUITION" &&
      balanceCents > 0 &&
      receivedCents > 0 &&
      `${copyPt.receivableLabel} ${money(balanceCents)}`,
    waivedCount > 0 && `${waivedCount} ${copyPt.waived2}`,
  ]
    .filter(Boolean)
    .join(" · ");
}

function paymentLabel(item: FinanceSchedule, free: boolean): string {
  const card = item.material?.payment === "INSTALLMENTS" && !free;
  return card ? `${paymentTerms(item)} ${copyPt.onTheCard}` : paymentTerms(item);
}

function plannedPaymentLabel(
  line: NonNullable<FinanceSchedule["plannedPayments"]>[number],
): string {
  return [
    formatDateOnlyBR(line.dueDate),
    line.method ?? copyPt.methodChosenAtPayment,
    line.externalInstallments > 1 &&
      formatMessage(copyPt.formatInInstallments2, line.externalInstallments),
    money(line.amountCents + line.feeCents),
    line.feeCents > 0 && `${copyPt.fee} ${line.feePct}% (${money(line.feeCents)})`,
  ]
    .filter(Boolean)
    .join(" · ");
}

/** When a book still owed is due, unless its planned payments already say it. */
function materialForecast(item: FinanceSchedule): string | null {
  const owed = item.kind === "MATERIAL" && item.collection.balanceCents > 0;
  return owed && !item.plannedPayments?.length ? item.firstDueDate : null;
}

function ItemTerms({ item }: { item: FinanceSchedule }): ReactElement {
  const free = item.material?.scholarshipPct === FULL_SCHOLARSHIP_PCT;
  const fee = item.material?.cardFeeCents ?? 0;
  const forecast = free ? null : materialForecast(item);
  return (
    <div className={styles.lineTerms}>
      <span>{[paymentLabel(item, free), settledLabel(item)].filter(Boolean).join(" · ")}</span>
      {item.plannedPayments?.map((line, index) => (
        <span key={index}>{plannedPaymentLabel(line)}</span>
      ))}
      {forecast && (
        <span>
          {copyPt.forecastOn} {formatDateOnlyBR(forecast)}
        </span>
      )}
      {fee > 0 && (
        <span>
          {copyPt.fee} {money(fee)} {copyPt.bulletLiquid} {money(item.totalCents)}
        </span>
      )}
    </div>
  );
}

function Adjustment({ label, cents }: { label: string; cents: number }): ReactElement | null {
  if (cents === 0) return null;
  return (
    <li className={styles.adjustment}>
      <div className={styles.line}>
        <span>{label}</span>
        <span />
        <span className={styles.amount}>
          {cents < 0 ? "−" : "+"} {money(Math.abs(cents))}
        </span>
      </div>
    </li>
  );
}

function TuitionScholarship({ contract }: { contract: FinanceContract }): ReactElement {
  return (
    <p>
      {contract.scholarshipPct === FULL_SCHOLARSHIP_PCT
        ? copyPt.fullScholarship
        : formatMessage(
            copyPt.formatScholarship,
            contract.scholarshipPct.toLocaleString("pt-BR"),
          )}{" "}
      {copyPt.bulletMonthly} {money(contract.monthlyAmountCents ?? 0)}.{" "}
      {copyPt.beforeTheScholarship} {money(contract.baseMonthlyAmountCents ?? 0)}.{" "}
      {contract.scholarshipAgreement}
    </p>
  );
}

/** Scholarships and agreements that explain the prices above. */
function ContractNotes({ contract }: { contract: FinanceContract }): ReactElement | null {
  const latest = contract.renegotiations?.[0];
  const reduction = contract.renegotiations?.reduce((sum, row) => sum + row.reductionCents, 0) ?? 0;
  const material = contract.schedules.filter((row) => (row.material?.scholarshipPct ?? 0) > 0);
  if (contract.scholarshipPct <= 0 && material.length === 0 && !latest) return null;
  return (
    <div className={styles.notes}>
      {contract.scholarshipPct > 0 && <TuitionScholarship contract={contract} />}
      {material.map((row) => (
        <p key={row.id}>
          {copyPt.materialsScholarshipLabel} {row.material?.scholarshipPct.toLocaleString("pt-BR")}
          %. {row.material?.scholarshipAgreement || copyPt.scholarshipAppliedToTeachingMaterial}
        </p>
      ))}
      {latest && (
        <p>
          {copyPt.lastDealLabel} {latest.installmentCount} {copyPt.installmentSAt}{" "}
          {money(latest.newAmountCents)}.
        </p>
      )}
      {reduction > 0 && (
        <p>
          {copyPt.theContractedAmountAlreadyIncludes} {money(reduction)}{" "}
          {copyPt.inRenegotiationReductions}
        </p>
      )}
    </div>
  );
}

function itemName(item: FinanceSchedule): string {
  if (!item.description) return kindName(item);
  return item.kind === "OTHER" ? item.description : `${kindName(item)} · ${item.description}`;
}

function kindName(item: FinanceSchedule): string {
  if (item.kind === "ENROLLMENT_FEE") return copyPt.enrollmentFee;
  if (item.kind === "OTHER") return copyPt.otherBilling;
  if (item.kind === "TUITION") return copyPt.tuitionPayments;
  if (item.material && item.material.items.length > 1) return copyPt.educationalMaterials;
  return item.materialName ?? copyPt.educationalMaterial;
}

function itemAmount(item: FinanceSchedule): number {
  return item.material?.chargedAmountCents ?? item.totalCents;
}

function paymentTerms(item: FinanceSchedule): string {
  if (item.plannedPayments?.length)
    return item.plannedPayments.length === 1
      ? copyPt.onePlannedInstallment
      : formatMessage(copyPt.formatPlannedInstallments, item.plannedPayments.length);
  const { material } = item;
  if (material?.scholarshipPct === FULL_SCHOLARSHIP_PCT) return copyPt.fullScholarship;
  if (typeof material?.chargedAmountCents === "number")
    return material.payment === "INSTALLMENTS"
      ? materialPaymentLabel(material.chargedAmountCents, material.quotedInstallments)
      : copyPt.upfront;
  return item.uniformAmountCents === null
    ? copyPt.variableInstallmentAmounts
    : `${item.installmentCount} × ${money(item.uniformAmountCents)}`;
}
