"use client";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import { useState, type ReactElement } from "react";
import type { RouterOutputs } from "@lazuli/api";
import { Checkbox, CurrencyInput, Field, FieldError, FormSection, Label } from "@lazuli/ui";
import { identifiedName } from "~/features/shared/namesake";
import { formatBRLFromCents, formatDateOnlyBR } from "~/lib/format";

type Options = RouterOutputs["finance"]["paymentReversalOptions"];
type Allocation = Options["allocations"][number];
export type ReversalAmounts = Record<string, number | null>;

/** A shared payment also paid for other students; only this student's part starts included. */
export function isOwnAllocation(row: Allocation, studentId: string): boolean {
  return row.students.some((student) => student.studentId === studentId);
}

function chargeOf(row: Allocation): string {
  return row.kind === "MATERIAL"
    ? copyPt.materials
    : formatMessage(copyPt.formatInstallment, row.sequenceNumber);
}
const studentsOf = (row: Allocation): string =>
  row.students.map(identifiedName).join(", ") || copyPt.reversalWithoutStudent;

type SectionProps = {
  options: Options;
  studentId: string;
  amounts: ReversalAmounts;
  locked: boolean;
  onAmount: (id: string, cents: number | null) => void;
};

export function ReversalAllocations(props: SectionProps): ReactElement {
  const { options, studentId } = props;
  const own = options.allocations.filter((row) => isOwnAllocation(row, studentId));
  const others = options.allocations.filter((row) => !isOwnAllocation(row, studentId));
  return (
    <FormSection title={copyPt.installmentsForThisPayment}>
      {own.map((row) => (
        <AllocationField key={row.id} row={row} {...props} />
      ))}
      {others.length > 0 && (
        <fieldset className="grid gap-3 border-t border-border pt-3" disabled={props.locked}>
          <legend className="sr-only">{copyPt.reversalOtherStudents}</legend>
          <div>
            <p aria-hidden="true" className="text-caption font-semibold">
              {copyPt.reversalOtherStudents}
            </p>
            <p className="text-caption text-muted-foreground">{copyPt.reversalOtherStudentsHint}</p>
          </div>
          {others.map((row) => (
            <OtherStudentAllocation key={row.id} row={row} {...props} />
          ))}
        </fieldset>
      )}
      {options.unallocatedAmountCents > 0 && (
        <p className="text-caption text-muted-foreground">
          {formatBRLFromCents(options.unallocatedAmountCents)}{" "}
          {copyPt.withoutAssignedInstallmentCanNotBeReversedHere}
        </p>
      )}
    </FormSection>
  );
}

type RowProps = SectionProps & { row: Allocation };

/** Including somebody else's charge takes a tick of its own; the amount only opens after it. */
function OtherStudentAllocation(props: RowProps): ReactElement {
  const { row, amounts, locked, onAmount } = props;
  const [included, setIncluded] = useState((amounts[row.id] ?? 0) > 0);
  return (
    <div className="flex items-start gap-2.5">
      <Checkbox
        className="mt-0.5"
        aria-label={formatMessage(copyPt.formatReversalInclude, chargeOf(row), studentsOf(row))}
        checked={included}
        disabled={locked || row.availableAmountCents === 0}
        onCheckedChange={(checked) => {
          setIncluded(checked);
          onAmount(row.id, checked ? row.availableAmountCents : 0);
        }}
      />
      <div className="min-w-0 flex-1">
        <AllocationField {...props} closed={!included} />
      </div>
    </div>
  );
}

function AllocationField({
  row,
  amounts,
  locked,
  onAmount,
  closed = false,
}: RowProps & { closed?: boolean }): ReactElement {
  const amount = amounts[row.id] ?? null;
  const tooMuch = (amount ?? 0) > row.availableAmountCents;
  return (
    <Field>
      <div className="flex items-center gap-3">
        <Label htmlFor={`reversal-${row.id}`} className="min-w-0 flex-1">
          <span className="block break-words">{studentsOf(row)}</span>
          <span className="block text-caption font-normal text-muted-foreground">
            {chargeOf(row)} · {copyPt.due} {formatDateOnlyBR(row.dueDate)} {copyPt.bulletAvailable}{" "}
            {formatBRLFromCents(row.availableAmountCents)}
          </span>
        </Label>
        <div className="w-28 shrink-0">
          <CurrencyInput
            id={`reversal-${row.id}`}
            name={`reversal-${row.id}`}
            autoComplete="off"
            placeholder={copyPt.r000}
            aria-invalid={tooMuch || undefined}
            aria-describedby={tooMuch ? `reversal-error-${row.id}` : undefined}
            size="sm"
            value={closed ? null : amount}
            disabled={locked || closed || row.availableAmountCents === 0}
            onValueChange={(value) => onAmount(row.id, value)}
          />
        </div>
      </div>
      {tooMuch && (
        <div>
          <FieldError id={`reversal-error-${row.id}`} match>
            {copyPt.theValueExceedsThatAvailableInThisInstallment}
          </FieldError>
        </div>
      )}
    </Field>
  );
}

/** Beside the total: whose charges, besides this student's, go back to being owed. */
export function AlsoReopens({
  options,
  studentId,
  amounts,
}: Pick<SectionProps, "options" | "studentId" | "amounts">): ReactElement | null {
  const rows = options.allocations.filter(
    (row) => (amounts[row.id] ?? 0) > 0 && !isOwnAllocation(row, studentId),
  );
  if (rows.length === 0) return null;
  const names = [...new Set(rows.map((row) => studentsOf(row)))].join(", ");
  return (
    <span className="text-caption font-medium text-warning">
      {formatMessage(copyPt.formatReversalAlsoReopens, names)}
    </span>
  );
}
