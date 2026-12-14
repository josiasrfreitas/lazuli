import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import { useState, type ReactElement } from "react";
import { ChevronRight } from "lucide-react";
import type { RouterOutputs } from "@lazuli/api";
import { Badge } from "@lazuli/ui";
import { formatBRLFromCents as money, formatDateOnlyBR } from "~/lib/format";
import { materialPaymentLabel } from "~/features/contracts/material-payment-label";
import { InvoiceTotals } from "./contract-invoice-totals";
import { ContractInstallments } from "./contract-installments";
import styles from "./contract-invoice.module.css";

export type FinanceContract = RouterOutputs["finance"]["studentSummary"]["contracts"][number];
export type FinanceSchedule = FinanceContract["schedules"][number];
const FULL_SCHOLARSHIP_PCT = 100;

export function ContractInvoice({ contract }: { contract: FinanceContract }): ReactElement {
  const rows = [...contract.schedules].toSorted(
    (left, right) => Number(right.kind === "TUITION") - Number(left.kind === "TUITION"),
  );
  const reduction = contract.renegotiations?.reduce((sum, row) => sum + row.reductionCents, 0) ?? 0;
  return (
    <div className={styles.container}>
      <div className={styles.itemsHeader} aria-hidden="true">
        <span>{copyPt.item}</span>
        <span>{copyPt.paymentCondition}</span>
        <span>{copyPt.contractedValue}</span>
      </div>
      <ol aria-label={copyPt.contractItems}>
        {rows.map((row) => (
          <InvoiceItem key={row.id} item={row} payerName={contract.payerName} />
        ))}
      </ol>
      <div className={styles.closing}>
        <div className={styles.conditions}>
          <TuitionScholarship contract={contract} />
          {contract.punctualityDiscountPct > 0 && (
            <p>
              <strong>{copyPt.punctuality}</strong>
              <br />
              {contract.punctualityDiscountPct.toLocaleString("pt-BR")}
              {copyPt.percentDiscountMonthlyPaymentsPaidUpDueDate}
            </p>
          )}
          {reduction > 0 && (
            <p>
              {copyPt.theContractedAmountAlreadyIncludes} {money(reduction)}{" "}
              {copyPt.inRenegotiationReductions}
            </p>
          )}
        </div>
        <InvoiceTotals rows={rows} tuition={contract} />
      </div>
    </div>
  );
}

function TuitionScholarship({ contract }: { contract: FinanceContract }): ReactElement | null {
  if (contract.scholarshipPct <= 0) return null;
  return (
    <details className={styles.scholarship}>
      <summary>
        {contract.scholarshipPct === FULL_SCHOLARSHIP_PCT
          ? copyPt.fullScholarship
          : formatMessage(
              copyPt.formatScholarship,
              contract.scholarshipPct.toLocaleString("pt-BR"),
            )}
        {" " + copyPt.bulletMonthly + " "}
        {money(contract.monthlyAmountCents ?? 0)}
      </summary>
      <p>
        {copyPt.beforeTheScholarship} {money(contract.baseMonthlyAmountCents ?? 0)}
      </p>
      <p className="whitespace-pre-wrap">{contract.scholarshipAgreement}</p>
    </details>
  );
}

function InvoiceItem({
  item,
  payerName,
}: {
  item: FinanceSchedule;
  payerName: string;
}): ReactElement {
  if (item.kind === "TUITION") return <TuitionItem item={item} payerName={payerName} />;
  return (
    <li className={styles.item}>
      <InvoiceDescription item={item} />
      <InvoiceTerms item={item} />
      <InvoiceValue item={item} />
    </li>
  );
}

function TuitionItem({
  item,
  payerName,
}: {
  item: FinanceSchedule;
  payerName: string;
}): ReactElement {
  const [expanded, setExpanded] = useState(false);
  return (
    <li className={styles.expandableItem}>
      <details onToggle={(event) => setExpanded(event.currentTarget.open)}>
        <summary className={styles.item}>
          <InvoiceDescription item={item} />
          <InvoiceTerms item={item} />
          <InvoiceValue item={item} />
        </summary>
        {expanded && <ContractInstallments orderId={item.id} payerName={payerName} />}
      </details>
    </li>
  );
}

function InvoiceDescription({ item }: { item: FinanceSchedule }): ReactElement {
  const status =
    item.material?.scholarshipPct === FULL_SCHOLARSHIP_PCT
      ? { label: copyPt.noCharge, variant: "neutral" as const }
      : invoiceItemStatus(item.collection);
  return (
    <div className={styles.description}>
      <div className={styles.itemTitle}>
        <h4>{invoiceItemName(item)}</h4>
        {item.kind === "TUITION" && <ChevronRight aria-hidden="true" className={styles.chevron} />}
        <Badge variant={status.variant}>{status.label}</Badge>
      </div>
      <ItemCollection item={item} />
      {item.material && item.material.items.length > 1 && (
        <p>{item.material.items.map((book) => book.name).join(" · ")}</p>
      )}
      {item.material && item.material.scholarshipPct > 0 && (
        <details className={styles.scholarship}>
          <summary>
            {copyPt.materialsScholarshipLabel}{" "}
            {item.material.scholarshipPct.toLocaleString("pt-BR")}%
          </summary>
          <p className="whitespace-pre-wrap">
            {item.material.scholarshipAgreement || copyPt.scholarshipAppliedToTeachingMaterial}
          </p>
        </details>
      )}
    </div>
  );
}

function ItemCollection({ item }: { item: FinanceSchedule }): ReactElement | null {
  const { paidCount, waivedCount, count } = item.collection;
  const showPaid = item.kind === "TUITION" && paidCount > 0;
  if (!showPaid && waivedCount === 0) return null;
  return (
    <div className={styles.itemStatus}>
      {showPaid && (
        <span>
          {paidCount} {copyPt.of} {count} {copyPt.paidInstallments2}
        </span>
      )}
      {waivedCount > 0 && (
        <span>
          {waivedCount} {copyPt.waived2}
        </span>
      )}
    </div>
  );
}

function InvoiceTerms({ item }: { item: FinanceSchedule }): ReactElement {
  const fullScholarship = item.material?.scholarshipPct === FULL_SCHOLARSHIP_PCT;
  const card = item.material?.payment === "INSTALLMENTS" && !fullScholarship;
  return (
    <div className={styles.terms}>
      <p>
        {paymentTerms(item)}
        {item.plannedPayments?.map((line, index) => (
          <span className="block text-caption" key={index}>
            {formatDateOnlyBR(line.dueDate)} · {line.method ?? copyPt.methodChosenAtPayment}{" "}
            {line.externalInstallments > 1 &&
              formatMessage(copyPt.formatInInstallments2, line.externalInstallments)}{" "}
            · {money(line.amountCents + line.feeCents)}
            {line.feeCents > 0 &&
              ` ${copyPt.feeLabelAlt} ${line.feePct}% (${money(line.feeCents)})`}
          </span>
        ))}
        {card ? " " + copyPt.onTheCard : ""}
      </p>
      {card && <span>{copyPt.singleReceptionForTheSchool}</span>}
      <MaterialDueDate item={item} fullScholarship={fullScholarship} />
      <MaterialCardFee item={item} />
    </div>
  );
}

function MaterialDueDate({
  item,
  fullScholarship,
}: {
  item: FinanceSchedule;
  fullScholarship: boolean;
}): ReactElement | null {
  if (item.kind !== "MATERIAL" || fullScholarship || !item.firstDueDate) return null;
  if (item.collection.balanceCents <= 0) return null;
  return (
    <span>
      {copyPt.forecastOn} {formatDateOnlyBR(item.firstDueDate)}
    </span>
  );
}

function MaterialCardFee({ item }: { item: FinanceSchedule }): ReactElement | null {
  if (!item.material || (item.material.cardFeeCents ?? 0) <= 0) return null;
  return (
    <span>
      {copyPt.fee} {money(item.material.cardFeeCents ?? 0)} {copyPt.bulletLiquid}{" "}
      {money(item.totalCents)}
    </span>
  );
}

function InvoiceValue({ item }: { item: FinanceSchedule }): ReactElement {
  return (
    <div className={styles.value}>
      {item.material && item.material.listPriceCents > itemAmount(item) && (
        <s
          className={styles.originalValue}
          aria-label={formatMessage(
            copyPt.formatFullPriceOfMaterials,
            money(item.material.listPriceCents),
          )}
        >
          {money(item.material.listPriceCents)}
        </s>
      )}
      <p>{money(itemAmount(item))}</p>
      {item.collection.receivedCents > 0 && item.collection.balanceCents > 0 && (
        <span>
          {copyPt.receivableLabel} {money(item.collection.balanceCents)}
        </span>
      )}
    </div>
  );
}

function invoiceItemName(item: FinanceSchedule): string {
  if (item.kind === "ENROLLMENT_FEE") return copyPt.enrollmentFee;
  if (item.kind === "OTHER") return copyPt.otherBilling;
  if (item.kind === "TUITION") return copyPt.tuitionPayments;
  if (item.material && item.material.items.length > 1) return copyPt.educationalMaterials;
  return item.materialName ?? copyPt.educationalMaterial;
}

function invoiceItemStatus(collection: FinanceSchedule["collection"]): {
  label: string;
  variant: "destructive" | "neutral" | "success" | "warning";
} {
  if (collection.overdueCount > 0) return { label: copyPt.delayed, variant: "destructive" };
  if (collection.balanceCents === 0 && collection.paidCount > 0 && collection.waivedCount > 0)
    return { label: copyPt.noBalance, variant: "neutral" };
  if (collection.balanceCents === 0 && collection.paidCount > 0)
    return { label: copyPt.paidInFull, variant: "success" };
  if (collection.balanceCents === 0 && collection.waivedCount > 0)
    return { label: copyPt.waived, variant: "neutral" };
  if (collection.receivedCents > 0) return { label: copyPt.partial, variant: "warning" };
  return { label: copyPt.receivable, variant: "neutral" };
}
export function itemAmount(schedule: FinanceSchedule): number {
  return schedule.material?.chargedAmountCents ?? schedule.totalCents;
}
export function paymentTerms(schedule: FinanceSchedule): string {
  if (schedule.plannedPayments?.length)
    return schedule.plannedPayments.length === 1
      ? "1 parcela prevista"
      : formatMessage(copyPt.formatPlannedInstallments, schedule.plannedPayments.length);
  const materialValue = schedule.material;
  if (materialValue?.scholarshipPct === FULL_SCHOLARSHIP_PCT) return copyPt.fullScholarship;
  if (typeof materialValue?.chargedAmountCents === "number")
    return materialValue.payment === "INSTALLMENTS"
      ? materialPaymentLabel(materialValue.chargedAmountCents, materialValue.quotedInstallments)
      : formatMessage(copyPt.formatUpfront, money(materialValue.chargedAmountCents));
  return schedule.uniformAmountCents === null
    ? copyPt.variableInstallmentAmounts
    : `${schedule.installmentCount} × ${money(schedule.uniformAmountCents)}`;
}
