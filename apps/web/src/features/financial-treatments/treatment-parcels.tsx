"use client";
import { formatMessage } from "../../i18n/format-message";
import copyPt from "../../i18n/pt";
import type { ReactElement } from "react";
import { CheckCheck, ListChecks, Plus, X } from "lucide-react";
import { saoPauloDateOnly } from "@lazuli/domain";
import { Button, Checkbox, cn, CurrencyInput, FormSection } from "@lazuli/ui";
import { firstTwoNames, formatBRLFromCents as money } from "~/lib/format";
import { Due } from "~/features/installments/payment/payment-amount";
import { positionedChargeLabel, overdueOn } from "~/features/installments/payment/payment-lines";
import { Reveal, Value } from "~/features/installments/payment/payment-parts";
import shared from "~/features/installments/payment/payment.module.css";
import { SectionTitle } from "./treatment-conditions";
import { treatmentLimit, treatmentReduction } from "./treatment-request";
import type { TreatmentRow, TreatmentState } from "./use-treatment";
import styles from "./treatment.module.css";

type StateProps = { state: TreatmentState };

export function TreatmentParcels({ state }: StateProps): ReactElement {
  const { visible } = state;
  // From the list, not from what is ticked: an unticked one must still say whose it is.
  const several = new Set(visible.map((row) => row.party.key)).size > 1;
  return (
    <FormSection
      title={<SectionTitle icon={ListChecks}>{copyPt.treatmentOverdue}</SectionTitle>}
      action={<ListActions state={state} />}
    >
      <ListStatus state={state} />
      {visible.length > 0 && (
        <ul className={styles.parcels} aria-label={copyPt.installmentsAvailableForNegotiation}>
          {visible.map((row) => (
            <Parcel key={row.id} row={row} state={state} several={several} />
          ))}
        </ul>
      )}
      {state.showAll && (state.available.hasNextPage || state.available.isFetchingNextPage) && (
        <div>
          <Button
            type="button"
            size="sm"
            variant="secondary"
            disabled={state.available.isFetchingNextPage}
            onClick={() => void state.available.fetchNextPage()}
          >
            {state.available.isFetchingNextPage
              ? copyPt.loadingProgress
              : copyPt.loadMoreInstallments}
          </Button>
        </div>
      )}
      <SelectionErrors state={state} />
    </FormSection>
  );
}

function ListActions({ state }: StateProps): ReactElement {
  const missing = state.rows.length > state.chosen.length;
  return (
    <div className={styles.listActions}>
      {state.showAll && missing && (
        <Button type="button" size="sm" variant="ghost" onClick={() => state.toggleAll(true)}>
          <CheckCheck aria-hidden /> {copyPt.treatmentAll}
        </Button>
      )}
      <Button type="button" size="sm" variant="ghost" onClick={state.toggleShowAll}>
        {state.showAll ? <X aria-hidden /> : <Plus aria-hidden />}
        {state.showAll ? copyPt.treatmentOnlyChosen : copyPt.treatmentIncludeOthers}
      </Button>
    </div>
  );
}

function ListStatus({ state }: StateProps): ReactElement | null {
  const { available, rows } = state;
  if (available.isError)
    return (
      <div role="alert" className="text-caption">
        {copyPt.unableToLoadInstallments}{" "}
        <Button type="button" variant="link" size="inline" onClick={() => void available.refetch()}>
          {copyPt.tryAgain2}
        </Button>
      </div>
    );
  if (rows.length > 0) return null;
  return (
    <p className="text-caption text-muted-foreground">{copyPt.noOverdueInstallmentsToNegotiate}</p>
  );
}

function SelectionErrors({ state }: StateProps): ReactElement {
  const missing = state.selected.filter((id) => !state.rows.some((row) => row.id === id));
  return (
    <>
      {missing.length > 0 && !state.available.isPending && !state.available.isError && (
        <p role="alert" className="text-caption text-destructive">
          {copyPt.thereAreUnsolicitedInstallmentsInTheSelection}{" "}
          <Button
            type="button"
            variant="link"
            size="inline"
            onClick={() => {
              for (const id of missing) state.toggle(id, false);
            }}
          >
            {copyPt.removeUnavailable}
          </Button>
        </p>
      )}
      {state.errors.selection && (
        <p role="alert" className="text-caption text-destructive">
          {state.errors.selection}
        </p>
      )}
    </>
  );
}

function Parcel({
  row,
  state,
  several,
}: StateProps & { row: TreatmentRow; several: boolean }): ReactElement {
  const checked = state.selected.includes(row.id);
  const id = `treatment-parcel-${row.id}`;
  return (
    <li className={styles.parcel} data-checked={checked || undefined}>
      <div>
        <div className={styles.parcelLine}>
          <Checkbox
            id={id}
            name={`parcel-${row.id}`}
            checked={checked}
            invalid={Boolean(state.errors.selection)}
            onCheckedChange={(next) => state.toggle(row.id, next)}
          />
          <label htmlFor={id}>
            <span>
              {positionedChargeLabel(row)}{" "}
              <span className={several ? shared.meta : "sr-only"} title={row.party.name}>
                {firstTwoNames(row.party.name)}
              </span>
            </span>
            <span className={shared.meta}>
              <Due
                dueDate={row.dueDate}
                overdueDays={overdueOn(row.dueDate, saoPauloDateOnly(new Date()))}
              />
            </span>
          </label>
          <ParcelAmount row={row} state={state} />
        </div>
        <Reveal open={checked && state.mode === "reduce" && row.chargesCents > 0}>
          <ReductionField row={row} state={state} />
        </Reveal>
      </div>
    </li>
  );
}

function ParcelAmount({ row, state }: StateProps & { row: TreatmentRow }): ReactElement {
  const wanted = state.selected.includes(row.id) ? treatmentReduction(row, state) : 0;
  const cut = wanted > treatmentLimit(row, state) ? 0 : wanted;
  const owed = row.balanceCents + (state.suspension ? 0 : row.agreedLateFeeCents);
  return (
    <div className={styles.parcelAmount}>
      {cut > 0 && <s className={cn(shared.meta, shared.enter, "font-numeric")}>{money(owed)}</s>}
      <Value className={styles.parcelTotal}>{money(owed - cut)}</Value>
    </div>
  );
}

function ReductionField({ row, state }: StateProps & { row: TreatmentRow }): ReactElement {
  const tooMuch = treatmentReduction(row, state) > row.chargesCents;
  const id = `reduction-${row.id}`;
  return (
    <div className={styles.reduce}>
      <label htmlFor={id} className={shared.label}>
        {copyPt.treatmentForgive}
      </label>
      <CurrencyInput
        id={id}
        name={id}
        aria-describedby={`${id}-limit`}
        autoComplete="off"
        size="sm"
        placeholder={copyPt.r000}
        className="font-numeric"
        value={state.amounts[row.id] ?? null}
        invalid={tooMuch}
        onValueChange={(value) => state.changeAmount(row.id, value)}
      />
      <span id={`${id}-limit`} className={tooMuch ? "text-caption text-destructive" : shared.meta}>
        {formatMessage(
          tooMuch ? copyPt.formatTreatmentAtMost : copyPt.formatTreatmentOutOf,
          money(row.chargesCents),
        )}
      </span>
    </div>
  );
}
