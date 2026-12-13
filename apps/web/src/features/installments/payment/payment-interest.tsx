import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import type { ReactElement } from "react";
import { formatBRLFromCents as money, formatDateOnlyBR } from "~/lib/format";
import type { PaymentFormState } from "./logic";
import type { PreviewRow } from "./draft";

type InterestDetails = NonNullable<NonNullable<PreviewRow["line"]>["interestDetails"]>;
export function PaymentInterest({ state }: { state: PaymentFormState }): ReactElement {
  const rows = state.preview.filter((row) => row.line?.interestDetails);
  return (
    <div className="grid gap-2 text-caption text-muted-foreground">
      {rows.map((row) => (
        <InterestRow key={row.installmentId} row={row} state={state} rowsCount={rows.length} />
      ))}
    </div>
  );
}

function InterestRow({
  row,
  state,
  rowsCount,
}: {
  row: PreviewRow;
  state: PaymentFormState;
  rowsCount: number;
}): ReactElement {
  const details = row.line!.interestDetails!;
  const chargedDays = details.periods.reduce((sum, period) => sum + period.days, 0);
  const item = state.draft.items.find((entry) => entry.row.installmentId === row.installmentId);
  return (
    <div key={row.installmentId} className="grid gap-1">
      {rowsCount > 1 && (
        <p className="font-medium text-foreground">
          {item?.row.beneficiaries.map((person) => person.fullName).join(", ") ||
            item?.row.payer.name}
          {" " + copyPt.bulletPart + " "}
          {item?.row.sequenceNumber}
        </p>
      )}
      {item && (
        <p className="font-numeric font-semibold text-foreground">
          {copyPt.dueDate} {formatDateOnlyBR(item.row.dueDate)}
        </p>
      )}
      <p>
        <span className="font-medium text-destructive">
          {chargedDays === details.overdueDays
            ? formatMessage(copyPt.formatDaysOverdue2, chargedDays)
            : formatMessage(copyPt.formatDaysWithInterest, chargedDays)}
        </span>
        {" · "}
        {details.monthlyPct.toLocaleString("pt-BR")}
        {copyPt.percentPerMonth}
      </p>
      <InterestPeriodDisclosure details={details} />
      <PostedInterest details={details} newInterestCents={row.line!.quote.newInterestCents} />
    </div>
  );
}

function InterestPeriodDisclosure({ details }: { details: InterestDetails }): ReactElement {
  if (details.periods.length === 1) return <InterestPeriods details={details} />;
  return (
    <details>
      <summary className="cursor-pointer">
        {copyPt.view} {details.periods.length} {copyPt.timePeriodsOfCalculation}
      </summary>
      <InterestPeriods details={details} />
    </details>
  );
}

function PostedInterest({
  details,
  newInterestCents,
}: {
  details: InterestDetails;
  newInterestCents: number;
}): ReactElement | null {
  if (details.postedInterestCents <= 0) return null;
  return (
    <p>
      {copyPt.accumulated} {money(details.accruedInterestCents)} {copyPt.alreadyReleased}{" "}
      {money(details.postedInterestCents)}
      {" = "}
      <span className="font-numeric text-foreground">
        {money(newInterestCents)} {copyPt.new2}
      </span>
    </p>
  );
}

function InterestPeriods({ details }: { details: InterestDetails }): ReactElement {
  return (
    <div className="grid gap-2">
      {details.periods.map((period) => (
        <div key={`${period.from}-${period.through}`}>
          <p>
            {formatDateOnlyBR(period.from)} {copyPt.toLabel} {formatDateOnlyBR(period.through)}{" "}
            {copyPt.bulletOn} {money(period.principalCents)}
          </p>
        </div>
      ))}
    </div>
  );
}
