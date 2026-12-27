import copyPt from "../../../i18n/pt";
import type { ReactElement } from "react";
import { formatBRLFromCents as money, formatDateOnlyBR } from "~/lib/format";
import { formatMessage } from "../../../i18n/format-message";
import { endingEnrollments, exitDateOf, terminationStatusText } from "./contract-termination-state";
import type { TerminationViewProps } from "./contract-termination-view";

/** The consequence, recalculated at every change: what is cancelled, charged and who leaves. */
export function TerminationSummary({
  preview,
  state,
  amounts,
}: TerminationViewProps): ReactElement {
  const { settlement } = amounts;
  const leaving = endingEnrollments(preview, state.draft);
  const staying = preview.enrollments.filter((row) => !leaving.includes(row));
  return (
    <section
      className="grid min-w-0 content-start gap-3 border-t pt-4 text-sm md:border-t-0 md:border-l md:pt-0 md:pl-6"
      aria-labelledby="termination-summary"
    >
      <h3 id="termination-summary" className="font-semibold">
        {copyPt.terminationSummary}
      </h3>
      <dl className="grid gap-2" aria-live="polite">
        <Amount
          label={copyPt.terminationSummaryReleased}
          cents={settlement.releasedPrincipalCents}
        />
        <Amount
          label={copyPt.terminationSummaryWaived}
          cents={settlement.waivedOverduePrincipalCents}
        />
        <Amount label={copyPt.terminationSummaryKept} cents={settlement.keptPrincipalCents} />
        <Amount
          label={formatMessage(
            copyPt.terminationFormatSummaryFee,
            amounts.feePct.toLocaleString("pt-BR"),
          )}
          cents={settlement.feeCents}
        />
        <Amount label={copyPt.terminationSummaryCharges} cents={amounts.chargesCents} />
        <Amount label={copyPt.terminationSettlement} cents={settlement.totalCents} total />
      </dl>
      <p className="text-caption text-muted-foreground">
        {settlement.totalCents === 0
          ? copyPt.terminationNoCharge
          : copyPt.terminationSettlementCreated}
      </p>
      <ul className="grid gap-1.5 border-t pt-3">
        <li>{terminationStatusText(preview, state.draft)}</li>
        {preview.enrollments.length === 0 && <li>{copyPt.terminationNoClass}</li>}
        {staying.map((row) => (
          <li key={row.id}>{formatMessage(copyPt.terminationFormatStaysInClass, row.className)}</li>
        ))}
        {leaving.map((row) => (
          <li key={row.id}>
            {formatMessage(
              copyPt.terminationFormatLeavesClass,
              row.className,
              formatDateOnlyBR(exitDateOf(row, amounts.effectiveDate)),
            )}
          </li>
        ))}
        {preview.openMaterialCents > 0 && (
          <li>
            {formatMessage(copyPt.terminationFormatOpenBooks, money(preview.openMaterialCents))}
          </li>
        )}
      </ul>
    </section>
  );
}

function Amount({
  label,
  cents,
  total = false,
}: {
  label: string;
  cents: number;
  total?: boolean;
}): ReactElement {
  return (
    <div
      className={`flex items-baseline justify-between gap-3 ${total ? "mt-1 border-t pt-3 font-semibold" : ""}`}
    >
      <dt>{label}</dt>
      <dd className="shrink-0 tabular-nums">{money(cents)}</dd>
    </div>
  );
}
