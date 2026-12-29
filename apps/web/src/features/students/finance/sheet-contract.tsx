"use client";
import { useCallback, useEffect, useRef, useState, type ReactElement, type RefObject } from "react";
import { useRouter } from "next/navigation";
import { byDate, hasReceipt, type LedgerEnrollment } from "@lazuli/domain/student-ledger";
import { Button, DialogTitle } from "@lazuli/ui";
import type { StudentLedger } from "@lazuli/validators";
import { trpc } from "~/lib/trpc";
import copyPt from "../../../i18n/pt";
import { ConflictNotice } from "../profile/contract-conflict";
import { useContractChange, type ContractChange } from "../profile/use-contract-change";
import { dateWaits } from "./inputs";
import { ContractConditions } from "./sheet-contract-parts";
import { ContractReview } from "./sheet-contract-review";
import { ContractRows } from "./sheet-contract-rows";
import { sheetDraft } from "./sheet-draft";
import {
  contractSheet,
  fixBlocked,
  rebased,
  type ContractOnRecord,
  type FixBlocked,
} from "./sheet-fix";
import { fixInput, reasonFor } from "./sheet-fix-save";
import { SheetLoading } from "./sheet-loading";
import { discountOver, enrollmentFrom, type SheetState } from "./sheet-state";
import { Total } from "./sheet-total";
import { sheetTotals } from "./sheet-totals";
import { useFirstField, useKept, type Change } from "./sheet";
import { useLedger, useStore, type SheetTarget } from "./store";
import { tooMuchWords } from "./texts";
import styles from "./sheet.module.css";

type Props = { target: SheetTarget; closer: RefObject<() => void> };
/** The contract and the charges, read together so that one never speaks of what the other lacks. */
type Reading = { contract: ContractOnRecord; ledger: StudentLedger };
type Typed = { from: SheetState; state: SheetState };

/** Amounts owed change with payments and with the day, so a cached contract is never edited. */
function useReading(contractId: string): {
  reading: Reading | null;
  error: string | null;
  read: () => void;
} {
  const utils = trpc.useUtils();
  const { studentId } = useLedger();
  const [reading, setReading] = useState<Reading | null>(null);
  const [error, setError] = useState<string | null>(null);
  const fetchAll = useCallback(async (): Promise<Reading> => {
    const now = { staleTime: 0, retry: false };
    const [source, terms, ledger] = await Promise.all([
      utils.finance.contractRestructureSchedule.fetch({ contractId }, now),
      utils.finance.contractTerms.fetch({ contractId }, now),
      utils.finance.studentLedger.fetch({ studentId }, now),
    ]);
    return { contract: { source, terms }, ledger };
  }, [contractId, studentId, utils]);
  const read = useCallback((): void => {
    setReading(null);
    setError(null);
    fetchAll().then(setReading, (error_: Error) => setError(error_.message));
  }, [fetchAll]);
  const asked = useRef(false);
  useEffect(() => {
    if (asked.current) return;
    asked.current = true;
    read();
  }, [read]);
  return { reading, error, read };
}

/** The sheet that creates an enrollment, filled with the contract of one that exists. */
export default function ContractSheet({ target, closer }: Props): ReactElement {
  const { enrollments } = useLedger();
  const contractId = enrollments.find(({ id }) => id === target.enrollmentId)?.contractId ?? "";
  const { reading, error, read } = useReading(contractId);
  /** What was typed over a contract that somebody else changed meanwhile. */
  const [typed, setTyped] = useState<Typed | null>(null);
  if (error)
    return (
      <div className={styles.review}>
        <DialogTitle>{copyPt.editContract}</DialogTitle>
        <p role="alert">{error}</p>
        <div>
          <Button onClick={read} size="sm" type="button" variant="secondary">
            {copyPt.tryAgain2}
          </Button>
        </div>
      </div>
    );
  const enrollment = reading?.ledger.enrollments.find(({ id }) => id === target.enrollmentId);
  if (!reading || !enrollment) return <SheetLoading title={copyPt.editContract} />;
  return (
    <Editing
      closer={closer}
      enrollment={enrollment}
      onAgain={(now) => {
        setTyped(now);
        read();
      }}
      reading={reading}
      target={target}
      typed={typed}
    />
  );
}

type EditingProps = Props & {
  reading: Reading;
  enrollment: LedgerEnrollment;
  typed: Typed | null;
  /** Read again, with what was typed. */
  onAgain: (now: Typed) => void;
};

/** From the contract as it is, with what was typed before over it, even if it changed since. */
function useCorrection({ reading, enrollment, target, typed }: EditingProps): {
  initial: SheetState;
  state: SheetState;
  setState: Change;
} {
  const { today } = useStore();
  const { contract, ledger } = reading;
  const [initial] = useState(() =>
    contractSheet(enrollment, {
      contract,
      today,
      mine: byDate(ledger.charges.filter((row) => row.enrollmentId === enrollment.id)),
    }),
  );
  const [state, setState] = useState<SheetState>(() => {
    const draft = sheetDraft(ledger.studentId, target);
    const before = typed ?? (draft?.from ? { from: draft.from, state: draft.state } : null);
    if (!before) return initial;
    const same = before.from.fix?.key === initial.fix?.key && before.from.today === today;
    return same ? before.state : rebased(before.state, { from: before.from, to: initial });
  });
  return { initial, state, setState };
}

function Editing(props: EditingProps): ReactElement {
  const { target, closer, reading, onAgain } = props;
  const { openSheet, readDraft } = useStore();
  const router = useRouter();
  const { initial, state, setState } = useCorrection(props);
  const before = { state, initial, contract: reading.contract };
  const [nothing, setNothing] = useState<SheetState | null>(null);
  const [reason, setReason] = useState("");
  const dirty = JSON.stringify(state) !== JSON.stringify(initial);
  const recorded = useKept({ target, state, from: initial }, dirty);
  const leave = (): void => {
    readDraft();
    if (target.back) router.push(target.back);
    openSheet(null);
  };
  const change = useContractChange(initial.contractId, {
    base: reading.contract,
    saved: copyPt.scheduleSaved,
    onSaved: () => {
      recorded();
      leave();
    },
  });
  useEffect(() => {
    closer.current = change.pending ? () => {} : leave;
  });
  const form = useFirstField();
  const { review, conflict } = change;
  const blocked = blockedWords(state);
  const submit = (at: HTMLFormElement): void => {
    if (change.pending || conflict) return;
    if (review) return change.save(review, reasonFor(reason, review.preview.changes));
    if (blocked || dateWaits(at)) return;
    const input = fixInput(before);
    const empty = input.operations.length === 0 && !input.extendEndsOn;
    setNothing(empty ? state : null);
    if (!empty) void change.prepare(input);
  };
  return (
    <form
      className={styles.sheet}
      data-paid={state.rows.some((row) => hasReceipt(row)) || undefined}
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        submit(event.currentTarget);
      }}
      ref={form}
    >
      <Rail {...{ initial, state, setState }} still={review !== null || change.pending} />
      <div className={styles.stage}>
        {review ? (
          <ContractReview onReason={setReason} preview={review.preview} reason={reason} />
        ) : (
          <ContractRows setState={setState} state={state} />
        )}
        <Foot
          change={change}
          dirty={dirty}
          missing={nothing === state ? copyPt.scheduleNothingChanged : blocked}
          onAgain={() => onAgain({ from: initial, state })}
          onClose={leave}
          stopped={blocked !== null}
        />
      </div>
    </form>
  );
}

function Rail({
  initial,
  state,
  setState,
  still,
}: {
  initial: SheetState;
  state: SheetState;
  setState: Change;
  /** What is under review does not change. */
  still: boolean;
}): ReactElement {
  const { studentName } = useStore();
  return (
    <div className={styles.rail} inert={still}>
      <header>
        <DialogTitle>{copyPt.editContract}</DialogTitle>
        <p>{studentName}</p>
      </header>
      <div className={styles.conditions}>
        <ContractConditions setState={setState} state={state} />
      </div>
      <Total before={sheetTotals(initial)} totals={sheetTotals(state)} />
    </div>
  );
}

const BLOCKED: Record<FixBlocked, string> = {
  period: copyPt.ledgerPeriodBackwards,
  monthly: copyPt.ledgerMissingMonthly,
  amounts: copyPt.sheetMissingAmounts,
};
function blockedWords(state: SheetState): string | null {
  const why = fixBlocked(state, enrollmentFrom(state));
  if (why === "monthly" && state.byTotal) return copyPt.sheetMissingTotal;
  if (why) return BLOCKED[why];
  const over = discountOver(state);
  return over && tooMuchWords(over);
}

function Said({ error, text }: { error: string | undefined; text: string | null }): ReactElement {
  if (!error) return <p role="status">{text}</p>;
  return (
    <p data-failed role="alert">
      {error}
    </p>
  );
}

function Foot({
  change: { review, conflict, pending, error, back },
  dirty,
  missing,
  stopped,
  onClose,
  onAgain,
}: {
  change: ContractChange;
  dirty: boolean;
  missing: string | null;
  stopped: boolean;
  onClose: () => void;
  onAgain: () => void;
}): ReactElement {
  if (conflict)
    return (
      <footer>
        <ConflictNotice onRefresh={onAgain} />
      </footer>
    );
  if (review)
    return (
      <footer>
        <Said error={error} text={null} />
        <small className={styles.kept} />
        <Button disabled={pending} onClick={back} size="sm" type="button" variant="ghost">
          {copyPt.back2}
        </Button>
        <Button key="save" loading={pending} size="sm" type="submit">
          {copyPt.scheduleSave}
        </Button>
      </footer>
    );
  return (
    <footer>
      <Said error={error} text={missing} />
      <small className={styles.kept} data-on={dirty || undefined}>
        {copyPt.ledgerDraftLasts}
      </small>
      <Button disabled={pending} onClick={onClose} size="sm" type="button" variant="ghost">
        {dirty ? copyPt.ledgerKeepDraft : copyPt.close}
      </Button>
      <Button disabled={stopped || !dirty} key="review" loading={pending} size="sm" type="submit">
        {copyPt.scheduleReview}
      </Button>
    </footer>
  );
}
