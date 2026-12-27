"use client";
import { useRef, useState, type FormEvent, type ReactElement } from "react";
import {
  Field,
  FieldDescription,
  FieldError,
  Input,
  Label,
  SegmentedControl,
  SegmentedControlItem,
  toastManager,
} from "@lazuli/ui";
import { financeCreateOrderInputSchema } from "@lazuli/validators";
import { SelectControl } from "~/features/classes/form-controls";
import { PartyPicker } from "~/features/contracts/party-picker";
import { trpc } from "~/lib/trpc";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import { ChargeFields } from "./charge-fields";
import {
  chargeErrors,
  chargeValues,
  payerFromRecord,
  hasContact,
  payerInput,
  recordDocument,
  recordPerson,
  type ChargeDraft,
  type ChargeKind,
  type PayerChoice,
} from "./charge-form-model";
import { ChargeFormFooter } from "./charge-form-parts";
import { contractName } from "./contract-line";
import { focusUnsettledDate } from "./date-field";
import type { StudentProfile } from "./logic";
import { RecordDialog, RecordDialogBody } from "./record-dialog";
import type { SaleBuyer } from "./sell-book-dialog";
import { contractOn, type StudentContract } from "./student-contracts-model";
import styles from "./charge-form.module.css";

const FORM_ID = "new-charge";
const NO_CONTRACT = "none";
const KINDS: { id: ChargeKind; label: string }[] = [
  { id: "ENROLLMENT_FEE", label: copyPt.enrollmentFee },
  { id: "MATERIAL", label: copyPt.book },
  { id: "OTHER", label: copyPt.chargeAdHoc },
];

export type NewChargeProps = {
  studentId: string;
  profile: StudentProfile | undefined;
  contracts: readonly StudentContract[];
  /** The contract on screen; the due date may point to another one. */
  focus: StudentContract | null;
  /** The payer of a charge the student already has. */
  knownPayer: { id: string; name: string } | undefined;
  contractsWithFee: ReadonlySet<string>;
  /** Already chosen when a shortcut opens this for one kind. */
  initialKind?: ChargeKind | undefined;
  today: string;
  /** The book, its price and scholarship come next, in the sale itself. */
  onSellBook: (owner: { contractId: string } | { buyer: SaleBuyer }) => void;
  onClose: () => void;
};

/** One entry for any charge that is not the monthly tuition, inside a contract or on its own. */
export function NewChargeDialog(props: NewChargeProps): ReactElement {
  const form = useNewCharge(props);
  const { kind, contractId, tried } = form;
  const sale = kind === "MATERIAL";
  return (
    <RecordDialog
      open
      title={copyPt.newCharge}
      description={copyPt.newChargeDescription}
      onClose={() => {
        if (!form.pending) props.onClose();
      }}
    >
      <RecordDialogBody>
        <form id={FORM_ID} noValidate onSubmit={form.submit}>
          <fieldset disabled={form.pending} className={styles.form}>
            <Field name="charge-kind" className={styles.wide}>
              <Label id="charge-kind-label">{copyPt.newChargeKind}</Label>
              <SegmentedControl
                size="sm"
                aria-labelledby="charge-kind-label"
                value={kind}
                onValueChange={(next) => next && form.setKind(next as ChargeKind)}
              >
                {KINDS.map(({ id, label }) => (
                  <SegmentedControlItem key={id} value={id}>
                    {label}
                  </SegmentedControlItem>
                ))}
              </SegmentedControl>
              <FieldError match={tried && !kind}>{copyPt.newChargeKindMissing}</FieldError>
            </Field>
            {props.contracts.length > 0 && (
              <div className={styles.wide}>
                <SelectControl
                  name="charge-contract"
                  label={copyPt.contract}
                  value={contractId ?? NO_CONTRACT}
                  onChange={(value) => form.setContract(value === NO_CONTRACT ? null : value)}
                  choices={[
                    ...props.contracts.map((row) => ({ value: row.id, label: contractName(row) })),
                    { value: NO_CONTRACT, label: copyPt.noContract },
                  ]}
                  error={form.contractError}
                />
              </div>
            )}
            {sale ? (
              <p className={`${styles.wide} ${styles.hint}`}>{copyPt.chargeBookNext}</p>
            ) : (
              <ChargeFields
                kind={kind ?? "ENROLLMENT_FEE"}
                draft={form.draft}
                errors={tried && kind ? chargeErrors(form.draft, kind) : {}}
                today={props.today}
                onChange={form.change}
              />
            )}
            {contractId === null && <PayerField {...form.payer} tried={tried} />}
          </fieldset>
        </form>
      </RecordDialogBody>
      <ChargeFormFooter
        formId={FORM_ID}
        submitLabel={sale ? copyPt.chargeBookContinue : copyPt.createCharge}
        pending={form.pending}
        error={form.error}
      />
    </RecordDialog>
  );
}

type PayerState = {
  payer: PayerChoice | null;
  loading: boolean;
  choose: (payer: PayerChoice | null) => void;
  /** Who the record names as payer when only the document is missing there. */
  undocumented: string | null;
  document: string;
  setDocument: (value: string) => void;
};

function PayerField({
  payer,
  loading,
  choose,
  undocumented,
  document,
  setDocument,
  tried,
}: PayerState & { tried: boolean }): ReactElement {
  const missing = tried && !payer && !loading;
  const shown = payer && {
    id: payer.mode === "existing" ? payer.payerId : payer.documentNumber,
    label: payer.name,
  };
  return (
    <>
      <div className={styles.wide}>
        <PartyPicker
          kind="payer"
          value={shown}
          draftValue={shown ?? undefined}
          onChange={(option) =>
            option && choose({ mode: "existing", payerId: option.id, name: option.label })
          }
          onClear={() => choose(null)}
          onCreate={() => {}}
          onSearchChange={() => {}}
          error={missing ? copyPt.chargePayerMissing : undefined}
        />
      </div>
      {undocumented ? (
        <Field name="payer-document" className={styles.wide}>
          <Label htmlFor="payer-document">
            {formatMessage(copyPt.formatPayerDocument, undocumented)}
          </Label>
          <Input
            id="payer-document"
            name="payer-document"
            size="sm"
            autoComplete="off"
            value={document}
            onChange={(event) => setDocument(event.target.value)}
          />
          <FieldDescription>{copyPt.chargePayerDocumentHint}</FieldDescription>
        </Field>
      ) : (
        !payer &&
        !loading && (
          <Field className={styles.wide}>
            <FieldDescription>{copyPt.chargePayerHint}</FieldDescription>
          </Field>
        )
      )}
    </>
  );
}

/** Starts with who already pays for this student, or with the person of the record. */
function usePayer({ profile, knownPayer }: NewChargeProps): PayerState {
  const [chosen, setChosen] = useState<PayerChoice | null | undefined>();
  const [typed, setTyped] = useState("");
  const query = recordDocument(profile, typed)?.documentNumber ?? "";
  const searching = !knownPayer && query !== "";
  const parties = trpc.finance.searchContractParties.useQuery({ query }, { enabled: searching });
  const person = recordPerson(profile);
  const undocumented =
    !knownPayer &&
    (chosen === undefined || chosen === null) &&
    person !== null &&
    hasContact(person) &&
    recordDocument(profile, "") === null;
  let suggested: PayerChoice | null = null;
  if (knownPayer) suggested = { mode: "existing", payerId: knownPayer.id, name: knownPayer.name };
  else if (parties.data && searching)
    suggested = payerFromRecord(profile, { payers: parties.data.payers, typed });
  return {
    payer: chosen ?? (chosen === null && !typed ? null : suggested),
    loading: searching && parties.isPending,
    choose: setChosen,
    undocumented: undocumented ? person.fullName : null,
    document: typed,
    setDocument: setTyped,
  };
}

type NewCharge = {
  kind: ChargeKind | null;
  setKind: (kind: ChargeKind) => void;
  contractId: string | null;
  setContract: (id: string | null) => void;
  contractError: string | undefined;
  draft: ChargeDraft;
  change: (patch: Partial<ChargeDraft>) => void;
  payer: PayerState;
  tried: boolean;
  submit: (event: FormEvent<HTMLFormElement>) => void;
  pending: boolean;
  error: string | undefined;
};

function useNewCharge(props: NewChargeProps): NewCharge {
  const { contracts, focus, today } = props;
  const [kind, setKind] = useState<ChargeKind | null>(props.initialKind ?? null);
  const [draft, setDraft] = useState<ChargeDraft>({
    description: "",
    cents: null,
    count: 1,
    firstDueDate: today,
  });
  /** Undefined until someone picks: the due date then suggests the contract. */
  const [picked, setPicked] = useState<string | null | undefined>();
  const [tried, setTried] = useState(false);
  const payer = usePayer(props);
  const create = useCreateCharge(props.onClose);
  const covering =
    draft.firstDueDate === today && focus ? focus : contractOn(contracts, draft.firstDueDate);
  const contractId = picked === undefined ? ((covering ?? focus)?.id ?? null) : picked;
  const contractError = contractProblem({ kind, contractId }, props);

  function submit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    setTried(true);
    if (!kind || contractError || create.pending || focusUnsettledDate(event.currentTarget)) return;
    if (kind === "MATERIAL") {
      if (contractId) props.onSellBook({ contractId });
      else if (payer.payer)
        props.onSellBook({ buyer: { studentId: props.studentId, payer: payer.payer } });
      return;
    }
    if (Object.keys(chargeErrors(draft, kind)).length > 0) return;
    if (!contractId && !payer.payer) return;
    create.run({
      kind,
      beneficiaryStudentIds: [props.studentId],
      ...chargeValues(draft),
      ...(draft.description.trim() && { description: draft.description.trim() }),
      ...(contractId ? { contractId } : { payer: payerInput(payer.payer!) }),
    });
  }
  return {
    kind,
    setKind,
    contractId,
    setContract: setPicked,
    contractError,
    draft,
    change: (patch) => setDraft((now) => ({ ...now, ...patch })),
    payer,
    tried,
    submit,
    pending: create.pending,
    error: create.error,
  };
}

function contractProblem(
  { kind, contractId }: { kind: ChargeKind | null; contractId: string | null },
  { contractsWithFee }: NewChargeProps,
): string | undefined {
  if (!contractId) return undefined;
  if (kind === "ENROLLMENT_FEE" && contractsWithFee.has(contractId)) return copyPt.chargeFeeExists;
  return undefined;
}

/** Creates the charge once: a retry of the same values keeps its identity. */
function useCreateCharge(onClose: () => void): {
  run: (values: object) => void;
  pending: boolean;
  error: string | undefined;
} {
  const utils = trpc.useUtils();
  const command = useRef({ id: crypto.randomUUID(), of: "" });
  const [invalid, setInvalid] = useState<string>();
  const mutation = trpc.finance.createOrder.useMutation({
    onSuccess: async () => {
      await Promise.all([
        utils.finance.invalidate(),
        utils.students.invalidate(),
        utils.dashboard.invalidate(),
      ]);
      toastManager.add({ title: copyPt.collectionCreated, type: "success" });
      onClose();
    },
  });
  return {
    pending: mutation.isPending,
    error: invalid ?? mutation.error?.message,
    run: (values) => {
      const of = JSON.stringify(values);
      if (command.current.of !== of) command.current = { id: crypto.randomUUID(), of };
      const input = financeCreateOrderInputSchema.safeParse({
        ...values,
        commandId: command.current.id,
      });
      setInvalid(input.success ? undefined : input.error.issues[0]?.message);
      if (input.success) mutation.mutate(input.data);
    },
  };
}
