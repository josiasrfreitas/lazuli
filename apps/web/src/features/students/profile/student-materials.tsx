"use client";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import { useQueryState } from "nuqs";
import { useState, type ReactElement } from "react";
import type { RouterOutputs } from "@lazuli/api";
import type { FinanceInstallmentRow } from "@lazuli/validators";
import {
  ToastAlert,
  Button,
  Dialog,
  DialogBackdrop,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogPortal,
  DialogTitle,
  InlineSkeleton,
} from "@lazuli/ui";
import { BookOpen, CheckCircle2, Wallet } from "lucide-react";
import { trpc } from "~/lib/trpc";
import { formatBRLFromCents as money, formatDateOnlyBR } from "~/lib/format";
import { PaymentDialog } from "~/features/installments/payment/payment-dialog";
import { visibleFinanceContracts } from "./finance-contract-terms";
import { StudentMaterialPlan } from "./student-material-plan";
import { MaterialReceipt, type MaterialTarget } from "./material-receipt";
import styles from "./student-materials.module.css";

type Summary = RouterOutputs["finance"]["studentSummary"];
type Materials = RouterOutputs["finance"]["studentMaterials"];
type Sale = Materials["acquisitions"][number];

export function StudentMaterials({
  studentId,
  studentName,
  summary,
}: {
  studentId: string;
  studentName: string;
  summary: Summary;
}): ReactElement {
  const [requested, setRequested] = useQueryState("material");
  const open = requested === "1";
  const [target, setTarget] = useState<MaterialTarget | null>(null);
  const [rows, setRows] = useState<FinanceInstallmentRow[]>([]);
  const [planning, setPlanning] = useState(false);
  const [pending, setPending] = useState(false);
  const query = trpc.finance.studentMaterials.useQuery({ studentId }, { enabled: open });
  const refresh = useMaterialsRefresh();
  const contract = visibleFinanceContracts(summary).find((row) => row.hasDetail);
  const plannable = plannableContract(contract, summary.asOf);
  function saved(): void {
    refresh();
    setPlanning(false);
    setTarget(null);
    setRows([]);
  }
  return (
    <>
      <StudentMaterialsDialog
        open={open && rows.length === 0}
        pending={pending}
        passingToPayment={rows.length > 0}
        studentName={studentName}
        title={materialsTitle({ planning, paying: target !== null })}
        onClose={() => {
          void setRequested(null);
          setPlanning(false);
          setTarget(null);
        }}
      >
        {planning && plannable ? (
          <StudentMaterialPlan
            contractId={plannable.id}
            startsOn={plannable.startsOn}
            endsOn={plannable.endsOn}
            today={summary.asOf}
            studentId={studentId}
            onBack={() => setPlanning(false)}
            onSaved={saved}
            onPending={setPending}
          />
        ) : (
          <MaterialsChoice
            target={target}
            setTarget={setTarget}
            setPending={setPending}
            saved={saved}
            library={{
              query,
              onReceive: setRows,
              onPlan: plannable ? () => setPlanning(true) : undefined,
              contractId: contract?.id,
            }}
          />
        )}
      </StudentMaterialsDialog>
      {open && rows.length > 0 && (
        <MaterialPayment rows={rows} onClose={() => setRows([])} onRegistered={saved} />
      )}
    </>
  );
}

function MaterialPayment({
  rows,
  onClose,
  onRegistered,
}: {
  rows: FinanceInstallmentRow[];
  onClose: () => void;
  onRegistered: () => void;
}): ReactElement {
  return (
    <PaymentDialog
      open
      rows={rows}
      onOpenChange={(next) => !next && onClose()}
      onRegistered={onRegistered}
    />
  );
}

function useMaterialsRefresh(): () => void {
  const utils = trpc.useUtils();
  return () =>
    void Promise.all([
      utils.finance.invalidate(),
      utils.students.invalidate(),
      utils.dashboard.invalidate(),
    ]);
}

/** Material can be planned only inside the vigência of the current contract. */
function plannableContract(
  contract: { id: string; startsOn?: string | null; endsOn?: string | null } | undefined,
  today: string,
): { id: string; startsOn: string; endsOn: string } | null {
  if (!contract?.startsOn || !contract.endsOn) return null;
  if (contract.startsOn > today || contract.endsOn < today) return null;
  return { id: contract.id, startsOn: contract.startsOn, endsOn: contract.endsOn };
}

function materialsTitle({ planning, paying }: { planning: boolean; paying: boolean }): string {
  if (planning) return copyPt.planMaterials;
  return paying ? copyPt.paymentOfMaterial : copyPt.educationalMaterial;
}

function MaterialsChoice({
  target,
  setTarget,
  setPending,
  saved,
  library,
}: {
  target: MaterialTarget | null;
  setTarget: (target: MaterialTarget | null) => void;
  setPending: (pending: boolean) => void;
  saved: () => void;
  library: Omit<Parameters<typeof MaterialLibrary>[0], "onPay">;
}): ReactElement {
  if (target)
    return (
      <MaterialReceipt
        target={target}
        onBack={() => setTarget(null)}
        onPending={setPending}
        onSaved={saved}
      />
    );
  return <MaterialLibrary {...library} onPay={setTarget} />;
}

function StudentMaterialsDialog({
  open,
  pending,
  passingToPayment,
  studentName,
  title,
  onClose,
  children,
}: {
  open: boolean;
  pending: boolean;
  passingToPayment: boolean;
  studentName: string;
  title: string;
  onClose: () => void;
  children: ReactElement;
}): ReactElement {
  return (
    <Dialog
      open={open}
      onOpenChange={(next, event) => {
        if (pending) {
          event.cancel();
          return;
        }
        if (!next) onClose();
      }}
    >
      <DialogPortal>
        <div className={styles.dialogScope}>
          <DialogBackdrop data-student-materials-backdrop="" />
          <DialogContent
            data-student-materials-dialog=""
            showCloseButton={!pending}
            finalFocus={() =>
              passingToPayment
                ? null
                : document.querySelector<HTMLElement>("#student-finance-actions")
            }
          >
            <DialogHeader>
              <DialogTitle>{title}</DialogTitle>
              <DialogDescription>{studentName}</DialogDescription>
            </DialogHeader>
            {children}
          </DialogContent>
        </div>
      </DialogPortal>
    </Dialog>
  );
}

function MaterialLibrary({
  query,
  onPlan,
  onPay,
  onReceive,
  contractId,
}: {
  onPlan: (() => void) | undefined;
  query: { data: Materials | undefined; isError: boolean; refetch: () => void };
  onPay: (target: MaterialTarget) => void;
  onReceive: (rows: FinanceInstallmentRow[]) => void;
  contractId: string | undefined;
}): ReactElement {
  let content = <InlineSkeleton className="h-24 w-full" aria-label={copyPt.loadingBooks} />;
  if (query.isError) {
    content = (
      <ToastAlert variant="destructive">
        {copyPt.failedToLoadBooks}{" "}
        <Button variant="link" onClick={() => void query.refetch()}>
          {copyPt.tryAgain2}
        </Button>
      </ToastAlert>
    );
  } else if (query.data) {
    content = (
      <BookList data={query.data} onPay={onPay} onReceive={onReceive} contractId={contractId} />
    );
  }
  return (
    <DialogBody>
      <div className={styles.body}>
        {onPlan && (
          <Button className="justify-self-start" onClick={onPlan}>
            {copyPt.planMaterials}
          </Button>
        )}
        {content}
      </div>
    </DialogBody>
  );
}

function BookList({
  data,
  onPay,
  onReceive,
  contractId,
}: {
  data: Materials;
  onPay: (target: MaterialTarget) => void;
  onReceive: (rows: FinanceInstallmentRow[]) => void;
  contractId: string | undefined;
}): ReactElement {
  const shownOrders = new Set<string>();
  const slots = data.plannedBooks.map((book) => {
    const sale = data.acquisitions.find(
      (acquisition) =>
        acquisition.contractId === book.contractId &&
        acquisition.books.some((item) => item.stageId === book.stageId),
    );
    if (sale) shownOrders.add(sale.id);
    return (
      <PlannedBook
        key={book.contractId + book.semester}
        book={book}
        sale={sale}
        openRows={data.openMaterialRows}
        onReceive={onReceive}
        onPay={onPay}
      />
    );
  });
  const history = data.acquisitions.filter((sale) => !shownOrders.has(sale.id));
  const hasSlots = data.plannedBooks.some((book) => book.contractId === contractId);
  return (
    <>
      {data.current.length > 0 && (
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <BookOpen className="size-4" aria-hidden /> {copyPt.inUse}{" "}
          {data.current.map((book) => book.name).join(", ")}
        </p>
      )}
      {slots.length > 0 && (
        <section>
          <h3>{copyPt.contractBooks}</h3>
          <ul className={styles.books}>{slots}</ul>
        </section>
      )}
      {history.length > 0 && (
        <section>
          <h3>{copyPt.otherMaterials}</h3>
          <ul className={styles.books}>
            {history.map((sale) => (
              <li key={sale.id}>
                <div className={styles.identity}>
                  <strong>{sale.books.map((book) => book.name).join(" + ")}</strong>
                </div>
                <BookPayment sale={sale} openRows={data.openMaterialRows} onReceive={onReceive} />
              </li>
            ))}
          </ul>
        </section>
      )}
      {slots.length === 0 && history.length === 0 && <p>{copyPt.noBooksRegistered}</p>}
      {contractId && !hasSlots && (
        <Button
          size="sm"
          variant="secondary"
          className="justify-self-start"
          onClick={() => onPay({ contractId, stageId: null })}
        >
          {copyPt.registerBookPayment}
        </Button>
      )}
    </>
  );
}

function ReceiptAction({ name, action }: { name: string; action: () => void }): ReactElement {
  return (
    <Button
      size="sm"
      variant="secondary"
      aria-label={formatMessage(copyPt.formatRecordPaymentOf, name)}
      onClick={action}
    >
      <Wallet aria-hidden />
      {copyPt.registerPayment}
    </Button>
  );
}

function BookPayment({
  sale,
  openRows,
  onReceive,
}: {
  sale: Sale;
  openRows: FinanceInstallmentRow[];
  onReceive: (rows: FinanceInstallmentRow[]) => void;
}): ReactElement {
  const rows = openRows.filter((row) => row.orderId === sale.id);
  if (rows.length > 0)
    return (
      <>
        <div className={styles.payment}>
          <strong>{money(sale.balanceCents)}</strong>
          <span>{copyPt.paying}</span>
        </div>
        <ReceiptAction
          name={sale.books.map((book) => book.name).join(" + ")}
          action={() => onReceive(rows)}
        />
      </>
    );
  return (
    <div className={styles.settled}>
      <strong>
        {sale.lastReceipt && <CheckCircle2 aria-hidden />}
        {sale.chargedCents ? money(sale.chargedCents) : copyPt.fullScholarship}
      </strong>
      {sale.lastReceipt ? (
        <span>
          {copyPt.paidIn} {formatDateOnlyBR(sale.lastReceipt.date)} · {sale.lastReceipt.method}
        </span>
      ) : (
        sale.chargedCents > 0 && (
          <span>{sale.balanceCents > 0 ? copyPt.paying : copyPt.noBalanceToBeReceived}</span>
        )
      )}
    </div>
  );
}

function PlannedPayment({ book }: { book: Materials["plannedBooks"][number] }): ReactElement {
  return (
    <div className={styles.payment}>
      {book.agreedPriceCents && <strong>{money(book.agreedPriceCents)}</strong>}
      <span>
        {book.acquisitionSemester
          ? formatMessage(copyPt.formatPaymentInSemester, book.acquisitionSemester)
          : copyPt.paymentWithoutADefinedDate}
      </span>
    </div>
  );
}

function PlannedBook({
  book,
  sale,
  openRows,
  onReceive,
  onPay,
}: {
  book: Materials["plannedBooks"][number];
  sale: Sale | undefined;
  openRows: FinanceInstallmentRow[];
  onReceive: (rows: FinanceInstallmentRow[]) => void;
  onPay: (target: MaterialTarget) => void;
}): ReactElement {
  const name = book.name ?? copyPt.bookToSet;
  return (
    <li>
      <div className={styles.identity}>
        <strong>{name}</strong>
        <span>
          {copyPt.book} {book.semester}
        </span>
      </div>
      {sale && <BookPayment sale={sale} openRows={openRows} onReceive={onReceive} />}
      {!sale && book.acquired && (
        <span className={styles.settled}>{copyPt.purchasedInAnotherContract}</span>
      )}
      {!sale && book.awaitingPayment && (
        <span className={styles.settled}>{copyPt.awaitingPaymentInAnotherContract}</span>
      )}
      {!sale && !book.acquired && !book.awaitingPayment && (
        <>
          <PlannedPayment book={book} />
          <ReceiptAction name={name} action={() => onPay(book)} />
        </>
      )}
    </li>
  );
}
