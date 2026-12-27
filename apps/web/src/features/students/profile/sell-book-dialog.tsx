"use client";
import { useRef, useState, type ReactElement } from "react";
import { CalendarDays } from "lucide-react";
import {
  Button,
  CurrencyInput,
  DialogClose,
  Field,
  FieldDescription,
  FieldError,
  InlineSkeleton,
  Input,
  Label,
  SearchSelect,
  ToastAlert,
} from "@lazuli/ui";
import type { RouterOutputs } from "@lazuli/api";
import {
  addContractMaterialInputSchema,
  type AddContractMaterialInput,
  type ContractMaterialInput,
} from "@lazuli/validators";
import { CalendarDatePicker } from "~/features/class-records/calendar-date-picker";
import { SelectControl } from "~/features/classes/form-controls";
import { BookScholarship } from "~/features/contracts/book-scholarship";
import {
  availableMaterialBooks,
  materialBookOptions,
} from "~/features/contracts/material-book-options";
import { formatBRLFromCents as money, formatDateOnlyBR } from "~/lib/format";
import { maskDateBR, parseDateBR } from "~/lib/masks";
import { trpc } from "~/lib/trpc";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import { payerInput, type PayerChoice } from "./charge-form-model";
import {
  RecordDialog,
  RecordDialogBody,
  RecordDialogFooter,
  useArrivalFocus,
} from "./record-dialog";
import {
  firstDueSuggestion,
  plannedFor,
  saleCents,
  saleFitsContract,
  saleLines,
  saleTerms,
  type SaleContract,
  type SaleDraft,
  type SaleLine,
} from "./sell-book-model";
import type { StudentBooks } from "./uncharged-books";
import styles from "./sell-book-dialog.module.css";

const FORM_ID = "sell-book";
const MAX_INSTALLMENTS = 12;
const FULL_PERCENT = 100;

type Catalog = RouterOutputs["finance"]["contractMaterialOptions"];
type Prices = NonNullable<RouterOutputs["finance"]["readMaterialPrice"]>;
type Planned = StudentBooks["planned"][number];

/** Outside a contract, the sale itself names the student and who pays. */
export type SaleBuyer = { studentId: string; payer: PayerChoice };
export type SaleTarget = {
  contract: SaleContract | null;
  buyer?: SaleBuyer | undefined;
  stageId: string | null;
  /** The contract row being charged, when the sale started from one. */
  planned?: Planned | undefined;
};

type SaleProps = {
  target: SaleTarget;
  books: StudentBooks;
  today: string;
  onSold: (sale: { orderId: string; name: string }) => void;
};

/** Selling always creates the charge; how it is paid is chosen later, in "Receber". */
export function SellBookDialog({
  open,
  target,
  onClose,
  finalFocus,
  ...sale
}: SaleProps & {
  open: boolean;
  onClose: () => void;
  finalFocus: () => HTMLElement | null;
}): ReactElement {
  const [pending, setPending] = useState(false);
  return (
    <RecordDialog
      open={open}
      title={target.planned ? copyPt.createCharge : copyPt.sellBook}
      description={`${saleOwner(target)}. ${copyPt.createsTheChargeOnTheRecordThePaymentIs}`}
      onClose={() => {
        if (!pending) onClose();
      }}
      finalFocus={finalFocus}
    >
      <SaleLoader {...sale} {...{ target, pending, setPending }} />
    </RecordDialog>
  );
}

function saleOwner({ contract, buyer }: SaleTarget): string {
  if (contract)
    return formatMessage(
      copyPt.formatContractTerm,
      formatDateOnlyBR(contract.startsOn),
      formatDateOnlyBR(contract.endsOn),
    );
  return formatMessage(copyPt.formatSaleWithoutContract, buyer?.payer.name ?? "");
}

function SaleLoader(
  props: SaleProps & { pending: boolean; setPending: (value: boolean) => void },
): ReactElement {
  const catalog = trpc.finance.contractMaterialOptions.useQuery();
  const prices = trpc.finance.readMaterialPrice.useQuery();
  if (catalog.data && prices.data)
    return <SaleForm {...props} catalog={catalog.data} prices={prices.data} />;
  const failed = catalog.isError || prices.isError;
  return (
    <>
      <RecordDialogBody>
        <SaleUnavailable
          failed={failed}
          missingPrice={prices.data === null}
          onRetry={() => void Promise.all([catalog.refetch(), prices.refetch()])}
        />
      </RecordDialogBody>
      <RecordDialogFooter>
        <DialogClose render={<Button variant="ghost" />}>{copyPt.cancel}</DialogClose>
        <Button disabled>{copyPt.createCharge}</Button>
      </RecordDialogFooter>
    </>
  );
}

function SaleUnavailable({
  failed,
  missingPrice,
  onRetry,
}: {
  failed: boolean;
  missingPrice: boolean;
  onRetry: () => void;
}): ReactElement {
  if (failed)
    return (
      <ToastAlert variant="destructive">
        {copyPt.failedToLoadBooks}{" "}
        <Button variant="link" onClick={onRetry}>
          {copyPt.tryAgain2}
        </Button>
      </ToastAlert>
    );
  if (missingPrice) return <p role="status">{copyPt.materialPriceMissingForReceivable}</p>;
  return (
    <div className={styles.sale} role="status" aria-label={copyPt.loadingBooks}>
      {[copyPt.book, copyPt.totalValue, copyPt.installments, copyPt.firstDueDate].map((label) => (
        <div key={label} className="grid gap-1.5 text-sm font-medium">
          {label}
          <InlineSkeleton shape="block" className="h-8 w-full" />
        </div>
      ))}
    </div>
  );
}

type SaleState = {
  stageId: string;
  chooseStage: (id: string) => void;
  draft: SaleDraft;
  change: (next: Partial<SaleDraft>) => void;
  dueText: string;
  setDueText: (value: string) => void;
  firstDue: string | null;
  planned: Planned | undefined;
  terms: ContractMaterialInput | null;
  lines: SaleLine[];
  error: string;
  /** Read before saving; it never stops the sale. */
  warning: string;
};

function useSale({
  target,
  books,
  today,
  catalog,
  prices,
}: Omit<SaleProps, "onSold"> & { catalog: Catalog; prices: Prices }): SaleState {
  const { contract } = target;
  const [stageId, setStageId] = useState(
    catalog.some((stage) => stage.id === target.stageId) ? (target.stageId ?? "") : "",
  );
  const [dueText, setDueText] = useState(() =>
    formatDateOnlyBR(firstDueSuggestion(contract, today)),
  );
  const [draft, setDraft] = useState<SaleDraft>({
    cents: null,
    count: 1,
    scholarshipPct: undefined,
    scholarshipAgreement: undefined,
  });
  const planned =
    target.planned ??
    (contract ? plannedFor(books.planned, { contractId: contract.id, stageId }) : undefined);
  const { shown, terms } = currentTerms(draft, { planned, catalog, stageId, prices });
  const firstDue = parseDateBR(dueText);
  const outcome = saleOutcome(terms, { contract, prices, firstDue });
  return {
    stageId,
    chooseStage: (id) => {
      setStageId(id);
      setDraft((now) => ({ ...now, cents: null }));
    },
    draft: shown,
    change: (next) => setDraft((now) => ({ ...now, ...next })),
    dueText,
    setDueText,
    firstDue,
    planned,
    terms,
    ...outcome,
  };
}

function currentTerms(
  draft: SaleDraft,
  {
    planned,
    catalog,
    stageId,
    prices,
  }: { planned: Planned | undefined; catalog: Catalog; stageId: string; prices: Prices },
): { shown: SaleDraft; terms: ContractMaterialInput | null } {
  const stage = catalog.find((item) => item.id === stageId);
  const agreed = (stage && planned?.agreedPriceCents) ?? null;
  const shown = { ...draft, cents: saleCents(draft.cents, { agreed, stage, prices }) };
  const terms =
    stage && shown.cents ? saleTerms(shown, { stage, prices, agreed: agreed !== null }) : null;
  return { shown, terms };
}

function saleOutcome(
  terms: ContractMaterialInput | null,
  {
    contract,
    prices,
    firstDue,
  }: { contract: SaleContract | null; prices: Prices; firstDue: string | null },
): Pick<SaleState, "lines" | "error" | "warning"> {
  if (!terms || !firstDue) return { lines: [], error: "", warning: "" };
  try {
    const lines = saleLines(terms, { prices, firstDueDate: firstDue });
    const fits = !contract || saleFitsContract(terms, { contract, firstDueDate: firstDue });
    return {
      lines,
      error: "",
      warning: fits
        ? ""
        : formatMessage(
            copyPt.formatSaleOutsideContract,
            formatDateOnlyBR(contract.startsOn),
            formatDateOnlyBR(contract.endsOn),
          ),
    };
  } catch {
    return { lines: [], error: copyPt.checkTheBookPrice, warning: "" };
  }
}

/** Creates the charge once: a retry of the same sale keeps its identity. */
function useSaleSubmit({
  sale,
  target: { contract, buyer },
  name,
  setPending,
  onSold,
}: {
  sale: SaleState;
  target: SaleTarget;
  name: string;
  setPending: (value: boolean) => void;
  onSold: SaleProps["onSold"];
}): { submit: () => void; error: string } {
  const command = useRef({ id: crypto.randomUUID(), of: "" });
  const mutation = trpc.finance.addContractMaterial.useMutation();
  const utils = trpc.useUtils();
  async function send(input: AddContractMaterialInput): Promise<void> {
    setPending(true);
    try {
      const { orderId } = await mutation.mutateAsync(input);
      await Promise.all([
        utils.finance.invalidate(),
        utils.students.invalidate(),
        utils.dashboard.invalidate(),
      ]);
      onSold({ orderId, name });
    } catch {
      // The mutation keeps the message shown in the form.
    } finally {
      setPending(false);
    }
  }
  return {
    error: mutation.error?.message ?? "",
    submit: () => {
      if (!sale.terms || !sale.firstDue || sale.error) return;
      const values = {
        ...(contract
          ? { contractId: contract.id }
          : buyer && { studentId: buyer.studentId, payer: payerInput(buyer.payer) }),
        ...(sale.planned && { semester: sale.planned.semester }),
        firstDueDate: sale.firstDue,
        material: sale.terms,
      };
      const of = JSON.stringify(values);
      if (command.current.of !== of) command.current = { id: crypto.randomUUID(), of };
      const input = addContractMaterialInputSchema.safeParse({
        ...values,
        commandId: command.current.id,
      });
      if (input.success) void send(input.data);
    },
  };
}

function SaleForm({
  onSold,
  pending,
  setPending,
  ...props
}: SaleProps & {
  catalog: Catalog;
  prices: Prices;
  pending: boolean;
  setPending: (value: boolean) => void;
}): ReactElement {
  const sale = useSale(props);
  const [tried, setTried] = useState(false);
  const { submit, error } = useSaleSubmit({
    sale,
    target: props.target,
    name: props.catalog.find((stage) => stage.id === sale.stageId)?.name ?? "",
    setPending,
    onSold,
  });
  useArrivalFocus();
  return (
    <>
      <RecordDialogBody>
        <form
          id={FORM_ID}
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            setTried(true);
            if (!pending) submit();
          }}
        >
          <fieldset disabled={pending} className={styles.sale}>
            <SaleFields {...props} {...{ sale, tried }} />
            {error && (
              <p role="alert" className={styles.alert}>
                {error}
              </p>
            )}
          </fieldset>
        </form>
      </RecordDialogBody>
      <RecordDialogFooter>
        <DialogClose render={<Button variant="ghost" disabled={pending} />}>
          {copyPt.cancel}
        </DialogClose>
        <Button type="submit" form={FORM_ID} loading={pending}>
          {sale.draft.scholarshipPct === FULL_PERCENT
            ? copyPt.confirmFullScholarship
            : copyPt.createCharge}
        </Button>
      </RecordDialogFooter>
    </>
  );
}

function SaleFields({
  target,
  books,
  today,
  catalog,
  sale,
  tried,
}: Omit<SaleProps, "onSold"> & {
  catalog: Catalog;
  sale: SaleState;
  tried: boolean;
}): ReactElement {
  return (
    <>
      <SaleBook
        {...{ catalog, sale, tried }}
        sold={books.soldStageIds}
        fixed={Boolean(target.planned?.stageId)}
      />
      <SalePrice sale={sale} tried={tried} />
      <SelectControl
        name="sale-installments"
        label={copyPt.installments}
        value={String(sale.draft.count)}
        onChange={(value) => sale.change({ count: Number(value) })}
        choices={Array.from({ length: MAX_INSTALLMENTS }, (_slot, index) => ({
          value: String(index + 1),
          label: index === 0 ? copyPt.upfront : formatMessage(copyPt.formatInstallments, index + 1),
        }))}
      />
      <DueDateField {...{ sale, today, tried }} />
      <SaleScholarship sale={sale} tried={tried} />
      <SalePreview lines={sale.lines} />
    </>
  );
}

function SaleBook({
  catalog,
  sold,
  sale,
  fixed,
  tried,
}: {
  catalog: Catalog;
  sold: string[];
  sale: SaleState;
  fixed: boolean;
  tried: boolean;
}): ReactElement {
  const [query, setQuery] = useState("");
  const options = materialBookOptions(catalog);
  const value = options.find((book) => book.id === sale.stageId) ?? null;
  const missing = tried && !value;
  return (
    <Field name="sale-book">
      <Label>{copyPt.book}</Label>
      <SearchSelect
        name="sale-book"
        placeholder={copyPt.searchByBookCodeOrTrack}
        value={value}
        query={query}
        disabled={fixed}
        onQueryChange={setQuery}
        options={availableMaterialBooks(options, { selected: sold, id: sale.stageId, query })}
        onSelect={(book) => {
          sale.chooseStage(book.id);
          setQuery("");
        }}
        onClear={() => sale.chooseStage("")}
        invalid={missing}
        emptyMessage={copyPt.noBooksFound}
      />
      <FieldError match={missing}>{copyPt.chooseTheBook}</FieldError>
    </Field>
  );
}

function SalePrice({ sale, tried }: { sale: SaleState; tried: boolean }): ReactElement {
  const agreed = Boolean(sale.planned?.agreedPriceCents);
  const invalid = tried && sale.stageId !== "" && !sale.draft.cents;
  return (
    <Field name="sale-price">
      <Label>{copyPt.totalValue}</Label>
      <CurrencyInput
        size="sm"
        name="sale-price"
        value={sale.draft.cents}
        onValueChange={(cents) => sale.change({ cents: cents ?? 0 })}
        disabled={agreed || sale.stageId === ""}
        invalid={invalid}
      />
      <FieldDescription>
        {agreed ? copyPt.amountAgreedInTheContract : copyPt.listPriceCanBeAdjusted}
      </FieldDescription>
      <FieldError match={invalid}>{copyPt.enterAValue}</FieldError>
    </Field>
  );
}

/** The project's date field: typed dd/mm/aaaa, with the shared calendar at the end. */
function DueDateField({
  sale,
  today,
  tried,
}: {
  sale: SaleState;
  today: string;
  tried: boolean;
}): ReactElement {
  const invalid = tried && !sale.firstDue;
  return (
    <Field name="sale-first-due">
      <Label>{copyPt.firstDueDate}</Label>
      <div className="relative">
        <Input
          size="sm"
          className="pr-9 font-numeric"
          placeholder="dd/mm/aaaa"
          inputMode="numeric"
          autoComplete="off"
          maxLength={10}
          value={sale.dueText}
          invalid={invalid || Boolean(sale.error)}
          onChange={(event) => sale.setDueText(maskDateBR(event.target.value))}
        />
        <div className="absolute inset-y-0 right-0 flex items-center">
          <CalendarDatePicker
            date={sale.firstDue ?? today}
            today={today}
            onChange={(date) => sale.setDueText(formatDateOnlyBR(date))}
            trigger={
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label={copyPt.openCalendarForTheFirstDueDate}
              >
                <CalendarDays aria-hidden="true" />
              </Button>
            }
          />
        </div>
      </div>
      <FieldError match={invalid}>{copyPt.enterAValidDate}</FieldError>
      <FieldError match={Boolean(sale.error)}>{sale.error}</FieldError>
      {sale.warning && <FieldDescription role="status">{sale.warning}</FieldDescription>}
    </Field>
  );
}

/** A price agreed in the contract already closed the deal, so it takes no scholarship on top. */
function SaleScholarship({
  sale,
  tried,
}: {
  sale: SaleState;
  tried: boolean;
}): ReactElement | null {
  if (!sale.terms || sale.planned?.agreedPriceCents) return null;
  const unexplained =
    tried && Boolean(sale.terms.scholarshipPct) && !sale.terms.scholarshipAgreement?.trim();
  return (
    <div className={styles.wide}>
      <BookScholarship
        terms={{ ...sale.terms, scholarshipAgreement: sale.draft.scholarshipAgreement }}
        change={({ scholarshipPct, scholarshipAgreement }) =>
          sale.change({
            scholarshipPct,
            scholarshipAgreement,
            ...(scholarshipPct === FULL_PERCENT && { count: 1 }),
          })
        }
      />
      {unexplained && (
        <p role="alert" className={styles.alert}>
          {copyPt.enterTheReasonForTheScholarship}
        </p>
      )}
    </div>
  );
}

function SalePreview({ lines }: { lines: SaleLine[] }): ReactElement | null {
  if (lines.length === 0) return null;
  return (
    <ol className={styles.preview} aria-label={copyPt.chargesThatWillBeCreated}>
      {lines.map((line) => (
        <li key={line.number}>
          <span>{formatMessage(copyPt.formatOf3, line.number, lines.length)}</span>
          <span>{formatDateOnlyBR(line.dueDate)}</span>
          <strong>{money(line.cents)}</strong>
        </li>
      ))}
    </ol>
  );
}
