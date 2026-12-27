"use client";
import { useState, type ReactElement } from "react";
import { Button, Input } from "@lazuli/ui";
import { formatBRLFromCents as money } from "~/lib/format";
import {
  TERM_NAMES,
  enrollmentOf,
  isPaid,
  monthKey,
  openTuition,
  postpone,
  receivedOf,
  resettleCredits,
  sameFacts,
  stretched,
  termOf,
  withoutCreditsFrom,
  type Charge,
  type LedgerEnrollment,
  type LedgerFacts,
  type LedgerKind,
  type TermName,
} from "@lazuli/domain/student-ledger";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import { Choice, DateBox, Field, Money, Pick } from "./inputs";
import { Panel } from "./panel";
import { useLedger, useProposal, useStore } from "./store";
import { KIND_LABEL, TERM_LABEL, chargeLabel, enrollmentName, movedWords, plural } from "./texts";
import styles from "./panel.module.css";

const KINDS = (["TUITION", "ENROLLMENT_FEE", "MATERIAL", "OTHER"] as const).map((id) => ({
  id,
  label: KIND_LABEL[id],
}));
const NO_ROWS: Charge[] = [];

type Fields = {
  cents: number | null;
  due: string;
  kind: LedgerKind;
  description: string;
  enrollmentId: string;
  own: Charge["own"];
};
/** The ledger with this charge changed, alone or with the unpaid ones after it. */
function edited(
  ledger: LedgerFacts,
  { charge, fields, wide }: { charge: Charge; fields: Fields; wide: boolean },
): { next: LedgerFacts; moved: ReturnType<typeof postpone<LedgerFacts>>; count: number } {
  const due = fields.due || charge.due;
  const cents = fields.cents ?? 0;
  const moved =
    due === charge.due ? null : postpone(ledger, { id: charge.id, due, onlyThis: !wide });
  const reached = new Set(
    wide && cents !== charge.cents ? followersOf(ledger, charge).map(({ id }) => id) : [],
  );
  const base = moved?.ledger ?? ledger;
  const enrollmentId = fields.enrollmentId || null;
  const charges = base.charges.map((row) => {
    if (row.id === charge.id) return { ...row, ...fields, due, cents, enrollmentId };
    return reached.has(row.id) ? { ...row, cents } : row;
  });
  const next = stretched({ enrollments: base.enrollments, charges }, enrollmentId);
  return { next, moved, count: reached.size + 1 };
}
function followersOf(ledger: LedgerFacts, charge: Charge): Charge[] {
  if (!charge.enrollmentId || charge.kind !== "TUITION") return NO_ROWS;
  return openTuition(ledger.charges, charge.enrollmentId).filter(
    (row) => row.id !== charge.id && row.due >= charge.due,
  );
}

export function EditPanel({ charge, tabs }: { charge: Charge; tabs: ReactElement }): ReactElement {
  const { open, save } = useStore();
  const ledger = useLedger();
  const [fields, setFields] = useState<Fields>({
    cents: charge.cents,
    due: charge.due,
    kind: charge.kind,
    description: charge.description,
    enrollmentId: charge.enrollmentId ?? "",
    own: charge.own,
  });
  const set = (patch: Partial<Fields>): void => setFields((now) => ({ ...now, ...patch }));
  const [reach, setReach] = useState<"one" | "next" | null>(null);
  const { cents, due } = fields;
  const after = followersOf(ledger, charge);
  const dateChanged = due !== "" && due !== charge.due;
  const sharable =
    (dateChanged || (cents !== null && cents !== charge.cents)) &&
    after.length > 0 &&
    !isPaid(charge);
  // Moving to another month moves the plan; another day or amount is usually only about this one.
  const usual = dateChanged && monthKey(due) !== monthKey(charge.due) ? "next" : "one";
  const scope = reach ?? usual;
  const wide = sharable && scope === "next";
  const { next, moved, count } = edited(ledger, { charge, fields, wide });
  const changed =
    !sameFacts(next.charges, ledger.charges) || !sameFacts(next.enrollments, ledger.enrollments);
  useProposal(changed ? next : null);

  const label = chargeLabel(charge);
  let sentence: string = copyPt.ledgerInPencil;
  if (moved) sentence = movedWords(moved);
  else if (wide)
    sentence = plural(
      count,
      [copyPt.ledgerNewAmountOne, copyPt.ledgerNewAmountMany],
      money(cents ?? 0),
    );
  return (
    <Panel
      {...(changed ? { action: copyPt.ledgerSaveChange, sentence } : {})}
      note={label}
      onSubmit={() =>
        save(
          next,
          formatMessage(wide ? copyPt.ledgerDidChangeMany : copyPt.ledgerDidChange, label),
          () => open({ kind: "charge", id: charge.id, tab: "edit" }),
        )
      }
      title={copyPt.ledgerChangeCharge}
    >
      {tabs}
      <div className={styles.grid}>
        <Field label={copyPt.ledgerAmount}>
          {(id) => (
            <Money autoFocus id={id} onChange={(value) => set({ cents: value })} value={cents} />
          )}
        </Field>
        <Field label={copyPt.ledgerDue}>
          {(id) => <DateBox id={id} onCommit={(iso) => set({ due: iso })} value={due} />}
        </Field>
      </div>
      {sharable ? (
        <div className={styles.enter}>
          <Choice
            label={copyPt.ledgerAppliesTo}
            onChange={setReach}
            options={[
              { id: "one", label: copyPt.ledgerOnlyThis },
              {
                id: "next",
                label: plural(after.length, [copyPt.ledgerThisAndNext, copyPt.ledgerThisAndNexts]),
              },
            ]}
            value={scope}
          />
        </div>
      ) : null}
      <Identity fields={fields} set={set} />
      {isPaid(charge) ? null : (
        <OwnTerms
          base={cents}
          charge={{ ...charge, own: fields.own }}
          enrollment={enrollmentOf(charge, ledger.enrollments)}
          onChange={(own) => set({ own })}
        />
      )}
      <Removal charge={charge} label={label} />
    </Panel>
  );
}

function Identity({
  fields,
  set,
}: {
  fields: Fields;
  set: (patch: Partial<Fields>) => void;
}): ReactElement {
  const { enrollments } = useLedger();
  return (
    <>
      <Choice
        hidden
        label={copyPt.ledgerKind}
        onChange={(kind) => set({ kind })}
        options={KINDS}
        value={fields.kind}
        wrap
      />
      <div className={styles.grid}>
        <Field label={copyPt.ledgerDescription}>
          {(id) => (
            <Input
              id={id}
              onChange={(event) => set({ description: event.target.value })}
              placeholder={copyPt.ledgerOptional}
              size="sm"
              value={fields.description}
            />
          )}
        </Field>
        <Field label={copyPt.ledgerEnrollment}>
          {(id) => (
            <Pick
              id={id}
              onChange={(enrollmentId) => set({ enrollmentId })}
              options={[
                { id: "", label: copyPt.ledgerNoEnrollment },
                ...enrollments.map((item) => ({ id: item.id, label: enrollmentName(item) })),
              ]}
              value={fields.enrollmentId}
            />
          )}
        </Field>
      </div>
    </>
  );
}

/** Cancelling and excluding never take money that was reserved here: it goes to the next one. */
function Removal({ charge, label }: { charge: Charge; label: string }): ReactElement {
  const { open, save, saving } = useStore();
  const ledger = useLedger();
  const [sure, setSure] = useState(false);
  const paid = isPaid(charge);
  const settle = (charges: Charge[]): LedgerFacts => {
    const after = { enrollments: ledger.enrollments, charges };
    return charge.enrollmentId
      ? resettleCredits<LedgerFacts>(ledger, after, charge.enrollmentId).ledger
      : after;
  };
  const remove = (): void => {
    if (paid && !sure) {
      setSure(true);
      return;
    }
    save(
      withoutCreditsFrom(settle(ledger.charges.filter(({ id }) => id !== charge.id)), charge.id),
      formatMessage(copyPt.ledgerDidRemove, label),
      () => open({ kind: "home" }),
    );
  };
  const cancel = (): void =>
    save(
      settle(
        ledger.charges.map((row) =>
          row.id === charge.id ? { ...row, canceled: !row.canceled } : row,
        ),
      ),
      formatMessage(charge.canceled ? copyPt.ledgerDidReactivate : copyPt.ledgerDidCancel, label),
    );
  return (
    <div className={styles.pair}>
      <Button disabled={saving} onClick={cancel} size="sm" type="button" variant="ghost">
        {charge.canceled ? copyPt.ledgerReactivate : copyPt.ledgerCancelCharge}
      </Button>
      <Button
        disabled={saving}
        onClick={remove}
        size="sm"
        type="button"
        variant="destructive-ghost"
      >
        {sure
          ? formatMessage(copyPt.ledgerRemoveWithReceipt, money(receivedOf(charge)))
          : copyPt.ledgerRemove}
      </Button>
    </div>
  );
}

/** Late fee, interest and discounts of this charge alone; empty follows the enrollment. */
function OwnTerms({
  charge,
  enrollment,
  base,
  onChange,
}: {
  charge: Charge;
  enrollment: LedgerEnrollment | undefined;
  base: number | null;
  onChange: (own: Charge["own"]) => void;
}): ReactElement {
  const values = TERM_NAMES.map((name) => ({ name, value: termOf(charge, enrollment, name) }));
  const active = values.some(({ value }) => (value ?? 0) > 0);
  const set = (name: TermName, cents: number | null): void => {
    const rest = Object.entries(charge.own).filter(([key]) => key !== name);
    onChange(Object.fromEntries(cents === null ? rest : [...rest, [name, cents]]));
  };
  return (
    <section className={styles.section}>
      <h3>{copyPt.ledgerOwnTerms}</h3>
      <div className={styles.grid}>
        {values.map(({ name, value }) => (
          <Field key={name} label={TERM_LABEL[name]}>
            {(id) => (
              <Money
                id={id}
                of={base}
                onChange={(cents) => set(name, cents)}
                placeholder={copyPt.ledgerNotAgreed}
                value={value}
              />
            )}
          </Field>
        ))}
      </div>
      {active ? (
        <button
          className={styles.link}
          onClick={() => onChange({ lateFee: 0, interest: 0, punctuality: 0, discount: 0 })}
          type="button"
        >
          {copyPt.ledgerZeroAll}
        </button>
      ) : (
        <p className={styles.quiet}>{copyPt.ledgerBareAmount}</p>
      )}
    </section>
  );
}
