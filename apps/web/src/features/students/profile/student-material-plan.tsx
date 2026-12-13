"use client";
import copyPt from "../../../i18n/pt";
import { useCallback, useRef, useState, type ReactElement } from "react";
import { Button, DialogBody, DialogFooter } from "@lazuli/ui";
import {
  addContractMaterialInputSchema,
  materialDueDatesInPeriod,
  type AddContractMaterialInput,
} from "@lazuli/validators";
import { emptyContractFields, type ContractFields } from "~/features/contracts/contract-form-model";
import { SemesterBooks, contractBooks } from "~/features/contracts/semester-books";
import { useSetupMaterial } from "~/features/contracts/contract-setup-material";
import { ContractBooksReview } from "~/features/contracts/contract-setup-sections";
import { formatDateOnlyBR } from "~/lib/format";
import { trpc } from "~/lib/trpc";

type PlanLine = AddContractMaterialInput;

/** Validates every book of the plan; command ids stay stable across retries of the same book. */
function planLines(
  rows: ReturnType<typeof contractBooks>,
  context: {
    contractId: string;
    startsOn: string;
    endsOn: string;
    today: string;
    commands: Map<string, string>;
  },
): { lines: PlanLine[] } | { error: string } {
  const lines: PlanLine[] = [];
  for (const row of rows) {
    const line = planLine(row, context);
    if (typeof line === "string") return { error: line };
    lines.push(line);
  }
  return lines.length === 0 ? { error: copyPt.addAtLeastOneBook } : { lines };
}

function planLine(
  row: ReturnType<typeof contractBooks>[number],
  { contractId, startsOn, endsOn, today, commands }: Parameters<typeof planLines>[1],
): PlanLine | string {
  if (!row.stageId || !row.acquisition?.schedule)
    return copyPt.selectABookAndSetTheInstallmentsToCollect;
  const firstDueDate = row.acquisition.firstDueDate ?? today;
  if (!materialDueDatesInPeriod(row.acquisition.schedule, { startsOn, endsOn, firstDueDate }))
    return copyPt.checkTheOrderOfDueDatesAndTheContract;
  const commandId = commands.get(row.stageId) ?? crypto.randomUUID();
  commands.set(row.stageId, commandId);
  const input = addContractMaterialInputSchema.safeParse({
    commandId,
    contractId,
    firstDueDate,
    material: row.acquisition,
  });
  return input.success ? input.data : (input.error.issues[0]?.message ?? "Confira o planejamento.");
}

export function StudentMaterialPlan({
  contractId,
  startsOn,
  endsOn,
  today,
  studentId,
  onSaved,
  onBack,
  onPending,
}: {
  contractId: string;
  startsOn: string;
  endsOn: string;
  today: string;
  studentId: string;
  onSaved: () => void;
  onBack: () => void;
  onPending: (value: boolean) => void;
}): ReactElement {
  const { fields, change } = usePlanFields({ studentId, startsOn, endsOn, today });
  const material = useSetupMaterial({ fields, change });
  const commands = useRef(new Map<string, string>());
  const [review, setReview] = useState(false);
  const [error, setError] = useState("");
  const save = trpc.finance.planContractMaterials.useMutation();
  return (
    <form
      className="flex min-h-0 flex-col"
      onSubmit={(event) => {
        event.preventDefault();
        const plan = planLines(contractBooks(fields.materialBooks), {
          contractId,
          startsOn,
          endsOn,
          today,
          commands: commands.current,
        });
        if ("error" in plan) {
          setError(plan.error);
          return;
        }
        setError("");
        if (!review) {
          setReview(true);
          return;
        }
        onPending(true);
        save.mutate(plan.lines, { onSuccess: onSaved, onSettled: () => onPending(false) });
      }}
    >
      <PlanBody
        review={review}
        pending={save.isPending}
        error={error || save.error?.message || ""}
        books={{ fields, change, material, contractId, today }}
      />
      <PlanFooter
        review={review}
        pending={save.isPending}
        onBack={review ? () => setReview(false) : onBack}
      />
    </form>
  );
}

/** A contract-shaped draft so the plan reuses the contract's book fields. */
function usePlanFields({
  studentId,
  startsOn,
  endsOn,
  today,
}: {
  studentId: string;
  startsOn: string;
  endsOn: string;
  today: string;
}): { fields: ContractFields; change: (key: keyof ContractFields, value: string) => void } {
  const [fields, setFields] = useState<ContractFields>(() => ({
    ...emptyContractFields,
    studentId,
    firstDueDate: formatDateOnlyBR(startsOn),
    endsOn: formatDateOnlyBR(endsOn),
    billingFirstDueDate: formatDateOnlyBR(today),
  }));
  const change = useCallback(
    (key: keyof ContractFields, value: string) =>
      setFields((previous) => (previous[key] === value ? previous : { ...previous, [key]: value })),
    [],
  );
  return { fields, change };
}

function PlanBody({
  review,
  pending,
  error,
  books,
}: {
  review: boolean;
  pending: boolean;
  error: string;
  books: {
    fields: ContractFields;
    change: (key: keyof ContractFields, value: string) => void;
    material: ReturnType<typeof useSetupMaterial>;
    contractId: string;
    today: string;
  };
}): ReactElement {
  const { fields, change, material, contractId, today } = books;
  return (
    <DialogBody>
      <fieldset disabled={pending} className="grid gap-3 py-3">
        {review ? (
          <ContractBooksReview
            firstDueDate={today}
            value={fields.materialBooks ?? "[]"}
            material={material}
          />
        ) : (
          <SemesterBooks
            fields={fields}
            change={change}
            material={material}
            errors={{}}
            contractId={contractId}
            requireReceivable
          />
        )}
        {error && <p role="alert">{error}</p>}
      </fieldset>
    </DialogBody>
  );
}

function PlanFooter({
  review,
  pending,
  onBack,
}: {
  review: boolean;
  pending: boolean;
  onBack: () => void;
}): ReactElement {
  return (
    <DialogFooter>
      <Button type="button" variant="secondary" disabled={pending} onClick={onBack}>
        {copyPt.back2}
      </Button>
      <Button type="submit" disabled={pending}>
        {review ? copyPt.createReceivables : copyPt.reviewLessonPlan}
      </Button>
    </DialogFooter>
  );
}
