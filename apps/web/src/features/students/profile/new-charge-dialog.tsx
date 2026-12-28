"use client";
import { useState, type FormEvent, type ReactElement } from "react";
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
import { useCommandId } from "./use-command-id";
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
            <Field name="charge-kind" render={<div className={styles.wide} />}>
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
        <Field name="payer-document" render={<div className={styles.wide} />}>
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
          <Field render={<div className={styles.wide} />}>
            <FieldDescription>{copyPt.chargePayerHint}</FieldDescription>
          </Field>
        )
      )}
    </>
  );
}

/** Who the record names as payer, when only the document is missing there. */
function undocumentedIn(profile: StudentProfile | undefined): string | null {
  const person = recordPerson(profile);
  return person && hasContact(person) && recordDocument(profile, "") === null
    ? person.fullName
    : null;
}
const asExisting = (payer: NewChargeProps["knownPayer"]): PayerChoice | null =>
  payer ? { mode: "existing", payerId: payer.id, name: payer.name } : null;

/** Taken off by hand it stays empty, until a document is typed. */
const payerNow = (
  chosen: PayerChoice | null | undefined,
  { typed, suggested }: { typed: string; suggested: PayerChoice | null },
): PayerChoice | null => chosen ?? (chosen === null && !typed ? null : suggested);

/** Starts with who already pays for this student, or with the person of the record. */
function usePayer({ profile, knownPayer }: NewChargeProps): PayerState {
  const [chosen, setChosen] = useState<PayerChoice | null | undefined>();
  const [typed, setTyped] = useState("");
  const query = recordDocument(profile, typed)?.documentNumber ?? "";
  const searching = !knownPayer && query !== "";
  const parties = trpc.finance.searchContractParties.useQuery({ query }, { enabled: searching });
  let suggested = asExisting(knownPayer);
  if (parties.data && searching)
    suggested = payerFromRecord(profile, { payers: parties.data.payers, typed });
  return {
    payer: payerNow(chosen, { typed, suggested }),
    loading: searching && parties.isPending,
    choose: setChosen,
    undocumented: knownPayer || chosen ? null : undocumentedIn(profile),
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

  function sell(): void {
    if (contractId) props.onSellBook({ contractId });
    else if (payer.payer)
      props.onSellBook({ buyer: { studentId: props.studentId, payer: payer.payer } });
  }
  function submit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    setTried(true);
    if (!kind || contractError || create.pending || focusUnsettledDate(event.currentTarget)) return;
    if (kind === "MATERIAL") {
      sell();
      return;
    }
    if (Object.keys(chargeErrors(draft, kind)).length > 0) return;
    const owner = ownerOf(contractId, payer.payer);
    if (!owner) return;
    const description = draft.description.trim();
    create.run({
      kind,
      beneficiaryStudentIds: [props.studentId],
      ...chargeValues(draft),
      ...(description && { description }),
      ...owner,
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

function ownerOf(
  contractId: string | null,
  payer: PayerChoice | null,
): { contractId: string } | { payer: ReturnType<typeof payerInput> } | null {
  if (contractId) return { contractId };
  return payer && { payer: payerInput(payer) };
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
  const commandId = useCommandId();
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
      const input = financeCreateOrderInputSchema.safeParse({
        ...values,
        commandId: commandId(values),
      });
      setInvalid(input.success ? undefined : input.error.issues[0]?.message);
      if (input.success) mutation.mutate(input.data);
    },
  };
}
