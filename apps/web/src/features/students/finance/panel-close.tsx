"use client";
import { useState, type ReactElement } from "react";
import { Checkbox } from "@lazuli/ui";
import type { ClosingReason, LedgerEnrollment } from "@lazuli/domain/student-ledger";
import { STUDENT_STATUS_LABELS } from "@lazuli/validators";
import { formatBRLFromCents as money, formatDateOnlyBR as date } from "~/lib/format";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import { keptClassWords } from "./attended-class";
import {
  endingOf,
  feeOf,
  firstDay,
  mistakeOf,
  type CloseForm,
  type Ending,
  type Fate,
  type Owed,
  type Place,
} from "./close-form";
import { EditContract } from "./enrollment-ways";
import { Choice, DateBox, Field, Money } from "./inputs";
import { Line, Notice, Panel } from "./panel";
import { payerExtras, payerLacks } from "./payer";
import { PayerPick } from "./payer-pick";
import { useLedger, useNewIds, useProposal, useStore } from "./store";
import { chargeLabel, enrollmentName, enrollmentTitle, plural } from "./texts";
import styles from "./panel.module.css";

const REASONS: { id: ClosingReason; label: string }[] = [
  { id: "DROPPED", label: copyPt.ledgerReasonLeft },
  { id: "SUSPENDED", label: copyPt.ledgerReasonPaused },
  { id: "COMPLETED", label: copyPt.ledgerReasonFinished },
  { id: "MISTAKE", label: copyPt.ledgerReasonWrong },
];
const FATES: { id: Fate; label: string }[] = [
  { id: "cancel", label: copyPt.cancel },
  { id: "keep", label: copyPt.ledgerKeepOpen },
];
const EACH: { id: Fate; label: string }[] = [
  ...FATES,
  { id: "pick", label: copyPt.ledgerPickWhich },
];
type Set = (patch: Partial<CloseForm>) => void;

export function ClosePanel({ enrollment }: { enrollment: LedgerEnrollment }): ReactElement {
  const { today } = useStore();
  const [form, setForm] = useState<CloseForm>({
    reason: "DROPPED",
    on: today,
    overdue: "keep",
    picked: [],
    coming: "cancel",
    kept: [],
    books: "keep",
    fee: null,
    joined: null,
    leaves: {},
    payer: null,
  });
  const set: Set = (patch) => setForm((now) => ({ ...now, ...patch }));
  const choice = (
    <Choice
      label={copyPt.whatHappened}
      onChange={(reason) => set({ reason })}
      options={REASONS}
      value={form.reason}
    />
  );
  return form.reason === "MISTAKE" ? (
    <WrongRecord enrollment={enrollment}>{choice}</WrongRecord>
  ) : (
    <Ends enrollment={enrollment} form={form} set={set}>
      {choice}
    </Ends>
  );
}

/** The button says what it does to the charges, with the number of them. */
function actionOf({ gone }: Ending): string {
  if (gone.length === 0) return copyPt.closeEnrollment;
  return gone.every(({ charge }) => charge.kind === "TUITION")
    ? plural(gone.length, [copyPt.ledgerCloseCancelOne, copyPt.ledgerCloseCancelMany])
    : plural(gone.length, [copyPt.ledgerCloseDropOne, copyPt.ledgerCloseDropMany]);
}

/** Something is charged, and neither the record nor a contract says who pays. */
function lacksPayer(
  { payer, enrollment }: { payer: object | null; enrollment: LedgerEnrollment },
  { form, ending }: { form: CloseForm; ending: Ending },
): boolean {
  const charges = (feeOf(form)?.cents ?? 0) > 0 || (form.joined !== null && ending.left > 1);
  return charges && !payer && !enrollment.contractId;
}
const labelOf = ({ reason }: CloseForm): string =>
  REASONS.find(({ id }) => id === reason)?.label ?? "";

function Sentence({
  ending,
  first,
  lacks,
  possible,
}: {
  ending: Ending;
  first: string;
  lacks: string | null;
  possible: boolean;
}): ReactElement {
  if (!possible) return <>{formatMessage(copyPt.ledgerDayUntilToday, date(first))}</>;
  return lacks ? <>{lacks}</> : <Outcome ending={ending} />;
}

function Ends({
  enrollment,
  form,
  set,
  children,
}: {
  enrollment: LedgerEnrollment;
  form: CloseForm;
  set: Set;
  children: ReactElement;
}): ReactElement {
  const { save, open, today } = useStore();
  const ledger = useLedger();
  const newId = useNewIds();
  const ending = endingOf(ledger, { enrollment, form, today, newId });
  const { next, closing, sides } = ending;
  const { on } = form;
  const first = firstDay(enrollment, today);
  const possible = on >= first && on <= today;
  useProposal(possible ? next : null);
  const title = enrollmentTitle(enrollment, ledger);
  const { payer: known } = ledger.details;
  const needsPayer = lacksPayer({ payer: known, enrollment }, { form, ending });
  const lacks = needsPayer ? payerLacks(form.payer) : null;
  return (
    <Panel
      action={actionOf(ending)}
      extra={possible ? <After ending={ending} /> : null}
      note={title}
      onSubmit={() =>
        save(next, {
          text: formatMessage(copyPt.ledgerDidClose, title, labelOf(form).toLowerCase()),
          after: () => open({ kind: "log" }),
          extras: { closing, ...(needsPayer && payerExtras(form.payer)) },
        })
      }
      ready={possible && lacks === null}
      saves
      sentence={<Sentence ending={ending} first={first} lacks={lacks} possible={possible} />}
      title={copyPt.endAction}
      tone="destructive"
      whole
    >
      {children}
      <div className={styles.grid}>
        <Field label={copyPt.day}>
          {(id) => (
            <DateBox id={id} onCommit={(iso) => set({ on: iso || today })} past value={on} />
          )}
        </Field>
        <AskFee form={form} set={set} />
      </div>
      <Fee enrollment={enrollment} form={form} set={set} />
      {ending.receivedAfter ? (
        <Notice>{formatMessage(copyPt.ledgerReceiptAfter, date(ending.receivedAfter))}</Notice>
      ) : null}
      <Charges form={form} set={set} sides={sides} />
      <Places form={form} places={ending.places} set={set} />
      {ending.left > 1 ? <Joined form={form} set={set} /> : null}
      {needsPayer ? <PayerPick onChange={(payer) => set({ payer })} value={form.payer} /> : null}
    </Panel>
  );
}

/** Credits already taken off, so the sum here is the one that stays or goes. */
const sum = (rows: Owed[]): string => money(rows.reduce((total, { cents }) => total + cents, 0));

/** Which of them are cancelled, one by one. */
function PickEach({
  rows,
  isOn,
  onChange,
}: {
  rows: Owed[];
  isOn: (id: string) => boolean;
  onChange: (id: string, on: boolean) => void;
}): ReactElement {
  const ledger = useLedger();
  return (
    <div
      aria-label={copyPt.ledgerPickToCancel}
      className={`${styles.targets} ${styles.enter}`}
      role="group"
    >
      <p className={styles.quiet}>{copyPt.ledgerPickToCancel}</p>
      {rows.map(({ charge, cents }) => (
        <label className={styles.target} key={charge.id}>
          <Checkbox checked={isOn(charge.id)} onCheckedChange={(on) => onChange(charge.id, on)} />
          <span>{chargeLabel(charge, ledger)}</span>
          <strong>{money(cents)}</strong>
        </label>
      ))}
    </div>
  );
}

/** Adds it to the list or takes it away. */
const toggled = (ids: string[], { id, on }: { id: string; on: boolean }): string[] =>
  on ? [...ids, id] : ids.filter((known) => known !== id);

/** Usually all of the ones ahead go or stay, so choosing among them is only a way in. */
function Coming({
  form,
  set,
  rows,
}: {
  form: CloseForm;
  set: Set;
  rows: Owed[];
}): ReactElement | null {
  if (rows.length === 0) return null;
  const picking = form.coming === "pick" && rows.length > 1;
  return (
    <>
      <Choice
        label={formatMessage(copyPt.ledgerComing, rows.length, sum(rows))}
        onChange={(value) => set({ coming: value })}
        options={picking ? EACH : FATES}
        value={form.coming === "pick" && !picking ? "cancel" : form.coming}
      />
      {picking ? (
        <PickEach
          isOn={(id) => !form.kept.includes(id)}
          onChange={(id, on) => set({ kept: toggled(form.kept, { id, on: !on }) })}
          rows={rows}
        />
      ) : null}
      {!picking && rows.length > 1 ? (
        <button
          className={styles.link}
          onClick={() => set({ coming: "pick", kept: [] })}
          type="button"
        >
          {copyPt.ledgerPickWhich}
        </button>
      ) : null}
    </>
  );
}

function Charges({
  form,
  set,
  sides: { overdue, coming, books },
}: {
  form: CloseForm;
  set: Set;
  sides: Ending["sides"];
}): ReactElement {
  const many = overdue.length > 1;
  return (
    <>
      {overdue.length > 0 ? (
        <Choice
          label={plural(overdue.length, [
            copyPt.ledgerOverdueOne,
            copyPt.ledgerOverdueMany,
            sum(overdue),
          ])}
          onChange={(value) => set({ overdue: value })}
          options={many ? EACH : FATES}
          value={form.overdue === "pick" && !many ? "keep" : form.overdue}
        />
      ) : null}
      {form.overdue === "pick" && many ? (
        <PickEach
          isOn={(id) => form.picked.includes(id)}
          onChange={(id, on) => set({ picked: toggled(form.picked, { id, on }) })}
          rows={overdue}
        />
      ) : null}
      <Coming form={form} rows={coming} set={set} />
      {books.length > 0 ? (
        <Choice
          label={plural(books.length, [
            copyPt.ledgerBooksAheadOne,
            copyPt.ledgerBooksAheadMany,
            sum(books),
          ])}
          onChange={(value) => set({ books: value })}
          options={FATES}
          value={form.books}
        />
      ) : null}
    </>
  );
}

const ENTRY: { id: "cancel" | "keep"; label: string }[] = [
  { id: "cancel", label: copyPt.cancel },
  { id: "keep", label: copyPt.ledgerKeepEntry },
];
/** Only what may go either way is asked; the usual case is told beside the button. */
function Places({
  form,
  places,
  set,
}: {
  form: CloseForm;
  places: Place[];
  set: Set;
}): ReactElement | null {
  const ledger = useLedger();
  // A move out of a class falls with it, so it is only asked while the student stays there.
  const falls = new Set(
    places.filter(({ leaves }) => leaves).flatMap(({ next }) => next.map(({ stay }) => stay.id)),
  );
  const asked = places.filter((place) => place.asked && !falls.has(place.stay.id));
  if (asked.length === 0) return null;
  return (
    <div className={styles.facts}>
      {asked.map(({ stay, open, leaves, next }) => {
        const answer = (value: boolean): void =>
          set({ leaves: { ...form.leaves, [stay.id]: value } });
        if (open.scheduled)
          return (
            <Choice
              key={stay.id}
              label={formatMessage(copyPt.ledgerEntryAsk, stay.name, date(stay.from))}
              onChange={(value) => answer(value === "cancel")}
              options={ENTRY}
              value={leaves ? "cancel" : "keep"}
            />
          );
        return (
          <div key={stay.id}>
            <label className={styles.check}>
              <Checkbox checked={leaves} onCheckedChange={(on) => answer(on)} />
              <span>{formatMessage(copyPt.ledgerLeavesToo, stay.name)}</span>
            </label>
            {leaves
              ? null
              : next.map(({ stay: entry, of }) =>
                  of ? (
                    <p className={styles.quiet} key={entry.id}>
                      {formatMessage(
                        copyPt.ledgerEntryStays,
                        entry.name,
                        enrollmentName(of, ledger),
                      )}
                    </p>
                  ) : null,
                )}
          </div>
        );
      })}
    </div>
  );
}

/** Nothing suggests a fee: it opens empty, and only when somebody asks for it. */
function AskFee({ form, set }: { form: CloseForm; set: Set }): ReactElement | null {
  if (form.reason === "COMPLETED" || form.fee) return null;
  return (
    <div className={styles.beside}>
      <button
        className={styles.link}
        onClick={() => set({ fee: { cents: null, due: null } })}
        type="button"
      >
        {copyPt.ledgerAskFee}
      </button>
    </div>
  );
}

function Fee({
  enrollment,
  form,
  set,
}: {
  enrollment: LedgerEnrollment;
  form: CloseForm;
  set: Set;
}): ReactElement | null {
  const fee = feeOf(form);
  if (!fee) return null;
  return (
    <div className={`${styles.grid} ${styles.enter}`}>
      <Field label={copyPt.ledgerLeavingFee}>
        {(id) => (
          <Money
            autoFocus
            id={id}
            of={enrollment.monthly}
            onChange={(cents) => set({ fee: { ...fee, cents } })}
            value={fee.cents}
          />
        )}
      </Field>
      <Field label={copyPt.dueDate}>
        {(id) => (
          <DateBox
            id={id}
            onCommit={(iso) => set({ fee: { ...fee, due: iso || null } })}
            value={fee.due ?? form.on}
          />
        )}
      </Field>
      <button className={styles.link} onClick={() => set({ fee: null })} type="button">
        {copyPt.ledgerDropFee}
      </button>
    </div>
  );
}

function Joined({ form, set }: { form: CloseForm; set: Set }): ReactElement {
  const { today } = useStore();
  return (
    <div className={styles.facts}>
      <label className={styles.check}>
        <Checkbox
          checked={form.joined !== null}
          onCheckedChange={(on) => set({ joined: on ? today : null })}
        />
        <span>{copyPt.ledgerJoinLeft}</span>
      </label>
      {form.joined === null ? null : (
        <div className={`${styles.grid} ${styles.enter}`}>
          <Field label={copyPt.dueDate}>
            {(id) => (
              <DateBox
                id={id}
                onCommit={(iso) => set({ joined: iso || today })}
                value={form.joined ?? today}
              />
            )}
          </Field>
        </div>
      )}
    </div>
  );
}

/** Owing something never keeps the enrollment from ending; it is only said how much. */
function After({ ending: { goneCents, owes, credit } }: { ending: Ending }): ReactElement | null {
  const ledger = useLedger();
  if (goneCents + owes + credit.left === 0 && credit.used.length === 0) return null;
  return (
    <div className={styles.after}>
      <Line label={copyPt.ledgerIsCanceled}>{money(goneCents)}</Line>
      <Line label={copyPt.ledgerStillOwes} strong>
        {money(owes)}
      </Line>
      {credit.left > 0 ? (
        <Line label={copyPt.ledgerCreditToReturn}>{money(credit.left)}</Line>
      ) : null}
      {credit.used.map(({ charge, cents }) => (
        <p className={styles.quiet} key={charge.id}>
          {formatMessage(
            copyPt.ledgerCreditTaken,
            money(cents),
            chargeLabel(charge, ledger).toLowerCase(),
          )}
        </p>
      ))}
    </div>
  );
}

function Outcome({ ending }: { ending: Ending }): ReactElement {
  const { details } = useLedger();
  const { closing, places, status } = ending;
  const days = new Map(closing.leaving.map(({ stayId, on }) => [stayId, on]));
  const left = places.flatMap(({ stay, next }) => {
    const day = days.get(stay.id);
    if (!day) return [];
    return [
      day === closing.on
        ? formatMessage(copyPt.ledgerLeavesClass, stay.name)
        : formatMessage(copyPt.ledgerLeavesLater, stay.name, date(day)),
      ...next.map((entry) => formatMessage(copyPt.ledgerEntryGoes, entry.stay.name)),
    ];
  });
  const now = STUDENT_STATUS_LABELS[details.status];
  return (
    <>
      {[
        ...left,
        status
          ? formatMessage(copyPt.ledgerStatusMoves, now, STUDENT_STATUS_LABELS[status])
          : formatMessage(copyPt.ledgerStatusStays, now),
        copyPt.ledgerEndCanUndo,
      ].join(" ")}
    </>
  );
}

function WrongRecord({
  enrollment,
  children,
}: {
  enrollment: LedgerEnrollment;
  children: ReactElement;
}): ReactElement {
  const { save, open, today } = useStore();
  const ledger = useLedger();
  const wrong = mistakeOf(ledger, { enrollment, today });
  const { next, closing, attended, blocked, receipts, unpaid } = wrong;
  useProposal(blocked ? null : next);
  const title = enrollmentTitle(enrollment, ledger);
  const names = attended.map(({ name }) => name).join(", ");
  return (
    <Panel
      action={copyPt.ledgerRemoveEnrollment}
      note={title}
      onSubmit={() =>
        save(next, {
          text: formatMessage(copyPt.ledgerDidRemoveEnrollment, title),
          after: () => open({ kind: "log" }),
          extras: { closing },
        })
      }
      ready={!blocked}
      saves
      sentence={
        blocked
          ? formatMessage(copyPt.ledgerAttendedBlocks, names)
          : [
              ...(unpaid > 0
                ? [plural(unpaid, [copyPt.ledgerUnpaidLeaveOne, copyPt.ledgerUnpaidLeaveMany])]
                : []),
              ...(receipts > 0
                ? [plural(receipts, [copyPt.ledgerReceiptStaysOne, copyPt.ledgerReceiptStaysMany])]
                : []),
              ...attended.map((stay) => keptClassWords(ledger, { enrollment, stay, today })),
              copyPt.ledgerEndCanUndo,
            ].join(" ")
      }
      title={copyPt.endAction}
      tone="destructive"
      whole
    >
      {children}
      {enrollment.contractId ? (
        <div className={styles.enter}>
          <p className={styles.quiet}>{copyPt.ledgerWrongNote}</p>
          <EditContract
            enrollment={enrollment}
            label={copyPt.ledgerFixInstead}
            onOpen={() => open({ kind: "enrollment", id: enrollment.id })}
            tab="installments"
          />
        </div>
      ) : null}
    </Panel>
  );
}
