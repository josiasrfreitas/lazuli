import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import { useId, useState, type ReactElement, type ReactNode } from "react";
import { Ellipsis, Paperclip, UserRound } from "lucide-react";
import {
  MAX_PAYMENT_PROOF_BYTES,
  MAX_THIRD_PARTY_NAME_LENGTH,
  PAYMENT_PROOF_ACCEPT,
} from "@lazuli/validators";
import {
  Button,
  CurrencyInput,
  FileUpload,
  Field,
  FieldDescription,
  FieldError,
  Input,
  Label,
  Popover,
  PopoverContent,
  PopoverTitle,
  PopoverTrigger,
} from "@lazuli/ui";
import { formatBRLFromCents as money } from "~/lib/format";
import { originLabel } from "../view-model";
import {
  draftReceipts,
  paymentDateLabel,
  receiptInstallmentCount,
  type DraftItem,
  type PreviewRow,
} from "./draft";
import type { PaymentFormState } from "./logic";
import { PaymentProofPicker } from "./payment-proof";
type RowProps = {
  item: DraftItem;
  preview: PreviewRow | undefined;
  state: PaymentFormState;
  showIndividualProof: boolean;
  individualProofDisabled: boolean;
};
const MAX_DATABASE_INSTALLMENTS = 2_147_483_647;
type Receipt = ReturnType<typeof draftReceipts>[number];

export function PaymentGrid({ state }: { state: PaymentFormState }): ReactElement {
  return (
    <div
      className="scrollbar-subtle flex max-h-96 min-w-0 flex-col gap-3 overflow-y-auto lg:max-h-[min(32rem,calc(100dvh-22rem))]"
      aria-label={copyPt.paymentCollections}
    >
      {draftReceipts(state.draft, state.preview).map((receipt) => (
        <PaymentReceipt key={receipt.commandId} receipt={receipt} state={state} />
      ))}
    </div>
  );
}

function PaymentReceipt({
  receipt,
  state,
}: {
  receipt: Receipt;
  state: PaymentFormState;
}): ReactElement {
  const items = state.draft.items.filter((item) => item.receiptId === receipt.commandId);
  const hasGeneralProof = Boolean(state.proofs[receipt.commandId]?.file);
  return (
    <PaymentReceiptGroup
      items={items}
      total={receipt.amountCents}
      attachment={<ReceiptAttachment receiptId={receipt.commandId} items={items} state={state} />}
    >
      {items.map((item) => (
        <PaymentGridRow
          key={item.row.installmentId}
          item={item}
          preview={state.preview.find((row) => row.installmentId === item.row.installmentId)}
          state={state}
          showIndividualProof={items.length > 1}
          individualProofDisabled={hasGeneralProof}
        />
      ))}
    </PaymentReceiptGroup>
  );
}

function ReceiptAttachment({
  receiptId,
  items,
  state,
}: {
  receiptId: string;
  items: DraftItem[];
  state: PaymentFormState;
}): ReactElement {
  return (
    <>
      {state.draft.externalFinancing && (
        <ExternalInstallments receiptId={receiptId} state={state} />
      )}
      {state.draft.method === "PIX" && <ThirdPartyNameField receiptId={receiptId} state={state} />}
      <PaymentProofPicker
        label={items.length > 1 ? copyPt.proofOfFullReceipt : copyPt.proofOfThisReceipt}
        description={
          items.length > 1 ? copyPt.useFieldIfChargesWereReceivedAttachEachLine : undefined
        }
        value={state.proofs[receiptId]}
        disabled={state.submitting || state.uncertain || state.registered}
        onChange={(file) => state.setProof(receiptId, file)}
        onError={(message) => state.setProofError(receiptId, message)}
      />
      {state.proofs[receiptId]?.file && (
        <p role="status" className="px-3 text-caption text-muted-foreground">
          {receiptReadingLabel(state.proofs[receiptId]?.fields)}
        </p>
      )}
    </>
  );
}

function receiptReadingLabel(fields: import("./receipt-fields").ReceiptFields | undefined): string {
  if (!fields) return copyPt.readingReceipts;
  const values = [fields.date, fields.cents && money(fields.cents)].filter(Boolean);
  return values.length > 0
    ? formatMessage(copyPt.formatCheckTheReceiptDetails, values.join(" · "))
    : copyPt.inconclusiveReadingCheckTheFieldsManually;
}

function ThirdPartyNameField({
  receiptId,
  state,
}: {
  receiptId: string;
  state: PaymentFormState;
}): ReactElement {
  const name = state.draft.thirdPartyNames[receiptId]?.trim();
  return (
    <details className="border-t border-border px-3 py-2 text-caption">
      <summary className="cursor-pointer text-muted-foreground">
        {copyPt.pixMadeByThird}
        {name ? ` · ${name}` : ""}
      </summary>
      <Field className="pt-2">
        <Label htmlFor={`third-party-${receiptId}`}>{copyPt.nameOfThePersonWhoMadeThePix}</Label>
        <Input
          id={`third-party-${receiptId}`}
          name={`third-party-${receiptId}`}
          autoComplete="name"
          disabled={state.submitting || state.uncertain || state.registered}
          placeholder={copyPt.nameOfThePersonWhoMadeThePix}
          size="sm"
          className="max-w-80"
          maxLength={MAX_THIRD_PARTY_NAME_LENGTH}
          value={state.draft.thirdPartyNames[receiptId] ?? ""}
          onChange={(event) =>
            state.dispatch({ type: "thirdPartyName", id: receiptId, value: event.target.value })
          }
        />
        <FieldDescription>{copyPt.thePayerInChargeRemainsTheSame}</FieldDescription>
      </Field>
    </details>
  );
}

function ExternalInstallments({
  receiptId,
  state,
}: {
  receiptId: string;
  state: PaymentFormState;
}): ReactElement {
  const count = receiptInstallmentCount(state.draft, receiptId);
  const invalid =
    !Number.isInteger(Number(count)) ||
    Number(count) < 1 ||
    Number(count) > MAX_DATABASE_INSTALLMENTS;
  return (
    <div className="flex flex-wrap items-end gap-3 border-t border-border px-3 py-2">
      <Field className="max-w-36">
        <Label htmlFor={`external-installments-${receiptId}`}>{copyPt.bankInstallments}</Label>
        <Input
          id={`external-installments-${receiptId}`}
          name={`external-installments-${receiptId}`}
          size="sm"
          type="number"
          inputMode="numeric"
          min={1}
          max={MAX_DATABASE_INSTALLMENTS}
          step={1}
          disabled={state.submitting || state.uncertain || state.registered}
          value={count}
          invalid={invalid}
          autoComplete="off"
          placeholder="1"
          onChange={(event) =>
            state.dispatch({
              type: "externalInstallments",
              id: receiptId,
              value: event.target.value,
            })
          }
        />
      </Field>
      <p className="pb-1 text-caption text-muted-foreground">
        {copyPt.theSchoolReceivesASinglePayment}
      </p>
    </div>
  );
}

function PaymentGridRow(props: RowProps): ReactElement {
  const [details, setDetails] = useState(false);
  const { item } = props;
  return (
    <div className="grid min-w-0 grid-cols-[minmax(0,1fr)_2rem] items-start gap-x-3 gap-y-2 px-3 py-2.5 sm:grid-cols-[minmax(0,1fr)_12rem_2rem]">
      <div className="min-w-0">
        <RowIdentity item={item} />
        <RowAmounts preview={props.preview} />
        {props.preview?.line?.materialReceipt && (
          <p className="mt-1 text-caption text-muted-foreground">
            {copyPt.sale} {money(props.preview.line.materialReceipt.chargedCents)}
            {" " + copyPt.bulletCardFee + " "}
            {money(props.preview.line.materialReceipt.feeCents)}
            {" " + copyPt.bulletNetReceipt + " "}
            {money(props.preview.line.materialReceipt.netCents)}
          </p>
        )}
      </div>
      <ReceivedField {...props} />
      <div className="col-start-2 row-start-1 sm:col-start-3">
        <PaymentRowActions
          item={item}
          state={props.state}
          details={details}
          setDetails={setDetails}
        />
      </div>
      {details && (
        <div className="col-span-full">
          <PaymentAllocation item={item} state={props.state} />
        </div>
      )}
    </div>
  );
}
function RowIdentity({ item }: Pick<RowProps, "item">): ReactElement {
  return (
    <div className="min-w-0 break-words">
      <p className="text-caption font-medium">
        {item.row.beneficiaries.map((person) => person.fullName).join(", ") || item.row.payer.name}
      </p>
      <p className="mt-0.5 text-caption text-muted-foreground">
        {originLabel(item.row.origin)}
        {item.row.origin !== "MATERIAL" && (
          <>
            {" "}
            {item.row.sequenceNumber}/{item.row.scheduleTotal}
          </>
        )}
        {" · "}
        <strong className="whitespace-nowrap font-numeric font-semibold text-foreground">
          {copyPt.dueDate} {paymentDateLabel(item.row.dueDate)}
        </strong>
      </p>
    </div>
  );
}
function RowAmounts({ preview }: Pick<RowProps, "preview">): ReactElement {
  const quote = preview?.line?.quote;
  return (
    <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 text-caption">
      <p className="text-muted-foreground">
        {copyPt.balance}{" "}
        <span className="whitespace-nowrap font-numeric text-foreground">
          {quote ? money(quote.balanceCents) : "—"}
        </span>
      </p>
      <RowAdjustments preview={preview} />
    </div>
  );
}

function RowAdjustments({ preview }: Pick<RowProps, "preview">): ReactElement | null {
  const quote = preview?.line?.quote;
  if (!quote) return null;
  return (
    <>
      {quote.newInterestCents > 0 && (
        <p className="whitespace-nowrap font-numeric text-muted-foreground">
          + {money(quote.newInterestCents)} {copyPt.interest}
        </p>
      )}
      {quote.discountCents > 0 && (
        <p className="font-numeric text-success">
          − {money(quote.discountCents)} {copyPt.discountPerPunctuality}
        </p>
      )}
    </>
  );
}

function ReceivedField(props: RowProps): ReactElement {
  const { item, preview, state } = props;
  const { amount, invalid } = receivedFieldState(item, preview);
  const error = receivedFieldError(item, { preview, error: state.error });
  return (
    <Field className="col-span-2 row-start-2 max-w-56 sm:col-span-1 sm:col-start-2 sm:row-start-1">
      <Label>{copyPt.valueReceived}</Label>
      <div className="flex items-center gap-1">
        {props.showIndividualProof && <IndividualProofButton {...props} />}
        <CurrencyInput
          name={`received-${item.row.installmentId}`}
          autoComplete="off"
          placeholder={copyPt.r000}
          size="sm"
          className="min-w-0 text-right font-numeric"
          value={amount}
          invalid={invalid || Boolean(error)}
          onValueChange={(value) =>
            state.dispatch({ type: "amount", id: item.row.installmentId, value })
          }
        />
      </div>
      <FieldDescription className="sm:text-right" aria-live="polite">
        {invalid ? copyPt.checkTheReceivedValue : rowEffect(state.loading, preview)}
      </FieldDescription>
      {(error || invalid) && (
        <FieldError match>{error ?? copyPt.enterAPositiveFigureUntilDischarge}</FieldError>
      )}
    </Field>
  );
}

function receivedFieldError(
  item: DraftItem,
  input: { preview: PreviewRow | undefined; error: string | null | undefined },
): string | null {
  if (input.preview?.error) return input.preview.error;
  return input.error?.includes(item.row.installmentId)
    ? copyPt.reviewThisBillAndUpdateThePreview
    : null;
}
function IndividualProofButton({ item, state, individualProofDisabled }: RowProps): ReactElement {
  return (
    <FileUpload
      compact
      value={[]}
      onValueChange={(files) => {
        if (files[0]) state.attachItemProof(item, files[0]);
      }}
      onValidationError={(message) => state.setProofError(item.receiptId, message)}
      accept={PAYMENT_PROOF_ACCEPT}
      acceptLabel="PDF, JPG ou PNG"
      maxSize={MAX_PAYMENT_PROOF_BYTES}
      disabled={individualProofDisabled || state.submitting || state.uncertain || state.registered}
      renderTrigger={(picker) => (
        <Button
          type="button"
          size="icon-sm"
          variant="ghost"
          aria-label={copyPt.receipt}
          disabled={picker.disabled}
          onClick={picker.open}
        >
          <Paperclip aria-hidden="true" />
        </Button>
      )}
    />
  );
}
function rowEffect(loading: boolean, preview: PreviewRow | undefined): string {
  if (loading) return copyPt.calculating;
  const quote = preview?.line?.quote;
  if (!quote) return copyPt.unavailablePreview;
  if (quote.remainingCents > 0)
    return formatMessage(copyPt.formatPartialRemaining, money(quote.remainingCents));
  return copyPt.fullDischarge;
}
function receivedFieldState(
  item: DraftItem,
  preview: PreviewRow | undefined,
): { amount: number | null; invalid: boolean } {
  const quote = preview?.line?.quote;
  const amount = item.amount === undefined ? (quote?.receivedCents ?? null) : item.amount;
  const invalid =
    item.amount === null ||
    (amount !== null && (amount <= 0 || (quote !== undefined && amount > quote.settlementCents)));
  return { amount, invalid };
}

export function PaymentAllocation({
  item,
  state,
}: {
  item: DraftItem;
  state: PaymentFormState;
}): ReactElement {
  const receipt = draftReceipts(state.draft, state.preview).find(
    (entry) => entry.commandId === item.receiptId,
  );
  const items = state.draft.items.filter((entry) => entry.receiptId === item.receiptId);
  return (
    <div className="space-y-2 border-t border-border pt-3 text-caption text-muted-foreground">
      <p>
        {copyPt.payerLabel} {item.row.payer.name}
      </p>
      <p>
        {copyPt.receivedPreviouslyInThisChargeLabel} {money(item.row.paidAmountCents)}
      </p>
      {items.length > 1 && (
        <>
          <p>{copyPt.billingOnTheSameReceipt}</p>
          <ul className="space-y-1">
            {items.map((entry) => (
              <li key={entry.row.installmentId} className="flex justify-between gap-3">
                <span>
                  {entry.row.beneficiaries.map((person) => person.fullName).join(", ")}
                  {" · "}
                  {originLabel(entry.row.origin)} {entry.row.sequenceNumber}/
                  {entry.row.scheduleTotal}
                </span>
                <span className="shrink-0 font-numeric">
                  {money(
                    receipt?.allocations.find(
                      (allocation) => allocation.installmentId === entry.row.installmentId,
                    )?.amountCents ?? 0,
                  )}
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
      <p>{copyPt.theBalanceShallConsiderNewChargesDiscountActualDate}</p>
    </div>
  );
}

export function PaymentReceiptGroup({
  items,
  total,
  children,
  attachment,
}: {
  items: DraftItem[];
  total: number;
  children: ReactNode;
  attachment?: ReactNode;
}): ReactElement {
  const id = useId();
  return (
    <section
      aria-labelledby={id}
      className="min-w-0 shrink-0 overflow-hidden rounded-md border border-border"
    >
      <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1 border-b border-border bg-muted px-3 py-2">
        <div className="min-w-0">
          <h3 id={id} className="flex min-w-0 items-start gap-2 text-caption font-semibold">
            <UserRound className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" aria-hidden />
            <span className="min-w-0 break-words">
              <span className="sr-only">{copyPt.payerLabel} </span>
              {items[0]?.row.payer.name}
            </span>
          </h3>
        </div>
        <div className="flex w-full flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5 sm:ml-auto sm:block sm:w-auto sm:shrink-0 sm:text-right">
          <p className="text-caption text-muted-foreground">
            {items.length} {items.length === 1 ? copyPt.charge2 : copyPt.charges2}{" "}
            {copyPt.bulletValue1Receipt}
          </p>
          <p className="font-numeric text-caption font-semibold">{money(total)}</p>
        </div>
      </div>
      <div className="divide-y divide-border">{children}</div>
      {attachment}
    </section>
  );
}

export function PaymentRowActions({
  item,
  state,
  details,
  setDetails,
}: {
  item: DraftItem;
  state: PaymentFormState;
  details: boolean;
  setDetails: (value: boolean) => void;
}): ReactElement {
  const [open, setOpen] = useState(false);
  const locked = state.submitting || state.uncertain;
  const act = (action: () => void): void => {
    action();
    setOpen(false);
  };
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        disabled={locked}
        aria-label={formatMessage(copyPt.formatActionsForTheChargeOf, item.row.payer.name)}
        render={<Button type="button" size="icon-sm" variant="ghost" />}
      >
        <Ellipsis aria-hidden="true" />
      </PopoverTrigger>
      <PopoverContent align="end" size="sm" showArrow={false} className="grid gap-1">
        <PopoverTitle className="sr-only">{copyPt.billingActions}</PopoverTitle>
        <Button
          type="button"
          variant="ghost"
          disabled={locked}
          className="justify-start"
          onClick={() => act(() => setDetails(!details))}
        >
          {details ? copyPt.hideDetails : copyPt.viewDetailsAndAllocation}
        </Button>
        <ReceiptMutationActions item={item} state={state} act={act} />
      </PopoverContent>
    </Popover>
  );
}

function ReceiptMutationActions({
  item,
  state,
  act,
}: {
  item: DraftItem;
  state: PaymentFormState;
  act: (action: () => void) => void;
}): ReactElement {
  const locked = state.submitting || state.uncertain;
  const canSplit =
    state.draft.items.filter((row) => row.receiptId === item.receiptId).length > 1 &&
    !state.proofs[item.receiptId]?.file;
  return (
    <>
      {canSplit && (
        <Button
          type="button"
          variant="ghost"
          disabled={locked}
          className="justify-start"
          onClick={() =>
            act(() =>
              state.dispatch({
                type: "split",
                id: item.row.installmentId,
                receiptId: crypto.randomUUID(),
              }),
            )
          }
        >
          {copyPt.separateReceive}
        </Button>
      )}
      <Button
        type="button"
        variant="ghost"
        disabled={locked}
        className="justify-start"
        onClick={() => act(() => state.dispatch({ type: "remove", id: item.row.installmentId }))}
      >
        {copyPt.removeReceptible}
      </Button>
    </>
  );
}
