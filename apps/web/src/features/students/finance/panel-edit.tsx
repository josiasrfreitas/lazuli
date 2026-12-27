"use client";
import { useState, type ReactElement } from "react";
import { Button } from "@lazuli/ui";
import {
  addMonths,
  asMoreTime,
  askedCharges,
  dayOf,
  enrollmentOf,
  isPaid,
  monthKey,
  monthsBetween,
  openTuition,
  postpone,
  sameFacts,
  stretched,
  type Charge,
  type LedgerFacts,
} from "@lazuli/domain/student-ledger";
import { formatBRLFromCents as money } from "~/lib/format";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import { DeedPanel, reactivated, removed, type EditDeed } from "./edit-deed";
import {
  Agreement,
  Identity,
  OwnTerms,
  WHY_LABEL,
  WhyChanged,
  Words,
  whyFacts,
  type Fields,
  type Why,
} from "./edit-parts";
import { Choice, DateBox, Field, Money, MonthStep } from "./inputs";
import { Panel } from "./panel";
import { ReasonField, reasonGiven, reasonLength, withReason } from "./reason";
import { useLedger, useProposal, useStore } from "./store";
import { chargeLabel, movedWords, plural } from "./texts";
import styles from "./panel.module.css";

const NO_ROWS: Charge[] = [];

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
  const next = stretched({ ...base, charges }, enrollmentId);
  return { next, moved, count: reached.size + 1 };
}
function followersOf(ledger: LedgerFacts, charge: Charge): Charge[] {
  if (!charge.enrollmentId || charge.kind !== "TUITION") return NO_ROWS;
  return openTuition(ledger.charges, charge.enrollmentId).filter(
    (row) => row.id !== charge.id && row.due >= charge.due,
  );
}

/** The whole state of the panel: what was typed, what it means and what it leaves behind. */
function useEdit(charge: Charge) {
  const { today } = useStore();
  const ledger = useLedger();
  const [fields, setFields] = useState<Fields>({
    cents: charge.cents,
    due: charge.due,
    kind: charge.kind,
    description: charge.description,
    enrollmentId: charge.enrollmentId ?? "",
    own: charge.own,
  });
  const [reach, setReach] = useState<"one" | "next" | null>(null);
  // The day somebody wrote stays the day of every month the steps go through.
  const [day, setDay] = useState(dayOf(charge.due));
  const [stepped, setStepped] = useState(false);
  const [why, setWhy] = useState<Why>("more");
  const [reason, setReason] = useState("");
  const { cents, due } = fields;
  const after = followersOf(ledger, charge);
  const dateChanged = due !== "" && due !== charge.due;
  const amountChanged = cents !== null && cents !== charge.cents;
  const sharable = (dateChanged || amountChanged) && after.length > 0 && !isPaid(charge);
  const alone = edited(ledger, { charge, fields, wide: false });
  const asks = askedCharges(ledger, alone.next, today).length > 0;
  // Moving to another month moves the plan; an overdue one going ahead is usually only about it.
  const moves = dateChanged && monthKey(due) !== monthKey(charge.due) && !asks;
  const scope = reach ?? (moves || (stepped && dateChanged) ? "next" : "one");
  const wide = sharable && scope === "next";
  const plain = wide ? edited(ledger, { charge, fields, wide }) : alone;
  const asked = askedCharges(ledger, plain.next, today);
  const timed = asked.length > 0 ? asMoreTime<LedgerFacts>(ledger, plain.next, today) : plain.next;
  const next = why === "more" ? timed : plain.next;
  const length = amountChanged ? reasonLength("cents", { ledger, rows: [charge] }) : 0;
  return {
    fields,
    set: (patch: Partial<Fields>): void => setFields((now) => ({ ...now, ...patch })),
    months: due ? monthsBetween(charge.due, due) : 0,
    setDue: (iso: string): void => {
      setFields((now) => ({ ...now, due: iso }));
      setStepped(false);
      if (iso) setDay(dayOf(iso));
    },
    /** One press takes it and the ones after it, unless the person said only this one. */
    step: (months: number): void => {
      setFields((now) => ({ ...now, due: addMonths(charge.due, months, day) }));
      setStepped(true);
    },
    after,
    sharable,
    scope,
    setReach,
    wide,
    next,
    moved: plain.moved,
    count: plain.count,
    changed:
      !sameFacts(next.charges, ledger.charges) || !sameFacts(next.enrollments, ledger.enrollments),
    asked: asked.length,
    why,
    setWhy,
    facts: whyFacts({ before: ledger, more: timed, wrong: plain.next }, asked, today),
    reason,
    setReason,
    length,
    ready: cents !== null && cents > 0 && reasonGiven(reason, length),
  };
}
type Form = ReturnType<typeof useEdit>;

function sentenceOf({ moved, wide, count, fields }: Form): string {
  if (moved) return movedWords(moved);
  if (!wide) return copyPt.ledgerInPencil;
  const words = [copyPt.ledgerNewAmountOne, copyPt.ledgerNewAmountMany] as const;
  return plural(count, words, money(fields.cents ?? 0));
}

/** The sentence of the history; saying that time was given already is the reason. */
function didWords(form: Form, label: string): string {
  const text = formatMessage(
    form.wide ? copyPt.ledgerDidChangeMany : copyPt.ledgerDidChange,
    label,
  );
  const why = form.asked > 0 ? WHY_LABEL[form.why] : "";
  return withReason(text, [why, form.reason.trim()].filter(Boolean).join("; "));
}

export function EditPanel({ charge, tabs }: { charge: Charge; tabs: ReactElement }): ReactElement {
  const { open, save } = useStore();
  const ledger = useLedger();
  const form = useEdit(charge);
  const [deed, setDeed] = useState<EditDeed | null>(null);
  const { fields, set, after, changed, next } = form;
  useProposal(changed && !deed ? next : null);
  const label = chargeLabel(charge);
  if (deed) return <DeedPanel charge={charge} deed={deed} onBack={() => setDeed(null)} />;
  return (
    <Panel
      {...(changed ? { action: copyPt.saveTransferToReview, sentence: sentenceOf(form) } : {})}
      note={label}
      onSubmit={() =>
        save(next, didWords(form, label), () =>
          open({ kind: "charge", id: charge.id, tab: "edit" }),
        )
      }
      ready={form.ready}
      title={copyPt.ledgerChangeCharge}
    >
      {tabs}
      <Agreement charge={charge} onUndo={() => setDeed("undo")} />
      <div className={styles.grid}>
        <Field label={copyPt.amount}>
          {(id) => (
            <Money
              autoFocus
              id={id}
              onChange={(value) => set({ cents: value })}
              value={fields.cents}
            />
          )}
        </Field>
        <Field label={copyPt.dueDate}>
          {(id) => (
            <DateBox
              disabled={Boolean(charge.extended)}
              id={id}
              onCommit={form.setDue}
              value={fields.due}
            />
          )}
        </Field>
        {charge.extended ? null : (
          <div className={styles.whole}>
            <MonthStep
              idle={copyPt.ledgerShiftIdle}
              label={copyPt.ledgerShiftDue}
              onChange={form.step}
              value={form.months}
            />
          </div>
        )}
      </div>
      {form.asked > 0 ? (
        <WhyChanged {...form.facts} onChange={form.setWhy} value={form.why} />
      ) : null}
      {form.sharable ? (
        <div className={styles.enter}>
          <Choice
            label={copyPt.ledgerAppliesTo}
            onChange={form.setReach}
            options={[
              { id: "one", label: copyPt.scheduleOnlyThis },
              {
                id: "next",
                label: plural(after.length, [copyPt.ledgerThisAndNext, copyPt.ledgerThisAndNexts]),
              },
            ]}
            value={form.scope}
          />
        </div>
      ) : null}
      {form.length > 0 ? (
        <div className={styles.enter}>
          <ReasonField onChange={form.setReason} value={form.reason} />
        </div>
      ) : null}
      <Identity charge={charge} fields={fields} set={set} />
      <Words charge={charge} fields={fields} set={set} />
      {isPaid(charge) ? null : (
        <OwnTerms
          base={fields.cents}
          charge={{ ...charge, own: fields.own }}
          enrollment={enrollmentOf(charge, ledger.enrollments)}
          onChange={(own) => set({ own })}
        />
      )}
      <Deeds charge={charge} onDeed={setDeed} />
    </Panel>
  );
}

/** What asks for nothing is done at once and can be undone; the rest has its own step. */
function Deeds({
  charge,
  onDeed,
}: {
  charge: Charge;
  onDeed: (deed: EditDeed) => void;
}): ReactElement {
  const { open, save, locked } = useStore();
  const ledger = useLedger();
  const label = chargeLabel(charge);
  const paid = isPaid(charge);
  const atOnce = !paid && reasonLength("remove", { ledger, rows: [charge] }) === 0;
  const remove = (): void => {
    if (!atOnce) return onDeed("remove");
    save(removed(ledger, charge), formatMessage(copyPt.ledgerDidRemove, label), () =>
      open({ kind: "home" }),
    );
  };
  return (
    <div className={styles.pair}>
      {charge.canceled ? (
        <Button
          disabled={locked}
          onClick={() =>
            save(reactivated(ledger, charge), formatMessage(copyPt.ledgerDidReactivate, label))
          }
          size="sm"
          type="button"
          variant="ghost"
        >
          {copyPt.ledgerReactivate}
        </Button>
      ) : null}
      {charge.canceled || paid ? null : (
        <Button onClick={() => onDeed("cancel")} size="sm" type="button" variant="ghost">
          {copyPt.ledgerCancelCharge}
        </Button>
      )}
      <Button
        disabled={atOnce && locked}
        onClick={remove}
        size="sm"
        type="button"
        variant="destructive-ghost"
      >
        {copyPt.delete}
      </Button>
    </div>
  );
}
