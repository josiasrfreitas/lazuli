"use client";
import { useState, type ReactElement } from "react";
import { Button } from "@lazuli/ui";
import {
  accountOf,
  addMonths,
  dayOf,
  dayOfDue,
  editCharge,
  editMany,
  enrollmentOf,
  expectedOn,
  followersOf,
  isPaid,
  isPartial,
  monthKey,
  monthsBetween,
  sameFacts,
  takesMoney,
  tuitionOf,
  type Charge,
  type DateReading,
  type Edited,
  type Kept,
  type LedgerFacts,
} from "@lazuli/domain/student-ledger";
import { formatBRLFromCents as money } from "~/lib/format";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import { DeedPanel, type EditDeed } from "./edit-deed";
import {
  Agreement,
  Identity,
  OwnTerms,
  Subtitle,
  WHY_LABEL,
  WhyChanged,
  Words,
  whyFacts,
  type Fields,
} from "./edit-parts";
import { Choice, DueStep, Field, Money } from "./inputs";
import { editKey, useKept } from "./kept";
import { Notice, Panel } from "./panel";
import { ReasonField, reasonGiven, reasonLength, withReason } from "./reason";
import { Resumed } from "./resumed";
import { staysWords } from "./stays";
import { useLedger, useProposal, useStore } from "./store";
import { chargeLabel, movedWords, plural } from "./texts";
import styles from "./panel.module.css";

/** The ones after this one that still owe, but keep their date, or their amount. */
function staysOf(
  ledger: LedgerFacts,
  { charge, what }: { charge: Charge; what: "date" | "cents" },
): Pick<Kept, "why">[] {
  if (!charge.enrollmentId) return [];
  return tuitionOf(ledger.charges, charge.enrollmentId).flatMap((row): Pick<Kept, "why">[] => {
    const account = accountOf(ledger, row);
    if (row.id === charge.id || row.due < charge.due || !takesMoney(account)) return [];
    if (isPartial(account)) return [{ why: "partial" }];
    return what === "date" && row.extended ? [{ why: "agreed" }] : [];
  });
}

type Typed = {
  fields: Fields;
  reach: "one" | "next" | null;
  /** The day somebody wrote stays the day of every month the steps go through. */
  day: number;
  stepped: boolean;
  why: DateReading;
  reason: string;
};
/** The whole state of the panel: what was typed, what it means and what it leaves behind. */
function useEdit(charge: Charge) {
  const { today } = useStore();
  const ledger = useLedger();
  const saved: Fields = {
    cents: charge.cents,
    due: charge.due,
    kind: charge.kind,
    description: charge.description,
    enrollmentId: charge.enrollmentId ?? "",
    own: charge.own,
  };
  // Closed by the X, by Esc or by opening something else, what was typed waits here.
  const kept = useKept<Typed>(
    { owner: ledger.studentId, key: editKey(charge.id), seen: saved, inMemory: true },
    {
      fields: saved,
      reach: null,
      day: dayOfDue(ledger.charges, charge),
      stepped: false,
      why: "more",
      reason: "",
    },
  );
  const { fields, reach, day, stepped, why, reason } = kept.value;
  const { cents, due } = fields;
  const after = followersOf(ledger, charge);
  const dateChanged = due !== "" && due !== charge.due;
  const amountChanged = cents !== null && cents !== charge.cents;
  const sharable = (dateChanged || amountChanged) && after.length > 0 && !isPaid(charge);
  const facts = {
    ...fields,
    due: due || charge.due,
    cents: cents ?? 0,
    ofDay: day,
    enrollmentId: fields.enrollmentId || null,
  };
  const edit = (wide: boolean, reading: DateReading): Edited<LedgerFacts> =>
    editCharge<LedgerFacts>(ledger, {
      id: charge.id,
      fields: facts,
      reach: wide ? "next" : "one",
      reading,
      today,
    });
  // Moving to another month moves the plan; an overdue one going ahead is usually only about it.
  const asks = dateChanged && edit(false, "more").asked.length > 0;
  const moves = dateChanged && monthKey(due) !== monthKey(charge.due) && !asks;
  const scope = reach ?? (moves || (stepped && dateChanged) ? "next" : "one");
  const wide = sharable && scope === "next";
  const more = edit(wide, "more");
  const wrong = more.asked.length > 0 ? edit(wide, "wrong") : more;
  const chosen = why === "more" ? more : wrong;
  const next = chosen.ledger;
  const what = dateChanged ? "date" : "cents";
  const length = amountChanged ? reasonLength("cents", { ledger, rows: [charge] }) : 0;
  return {
    kept,
    fields,
    set: (patch: Partial<Fields>): void =>
      kept.set((now) => ({ fields: { ...now.fields, ...patch } })),
    months: due ? monthsBetween(charge.due, due) : 0,
    setDue: (iso: string): void =>
      kept.set((now) => ({
        fields: { ...now.fields, due: iso },
        stepped: false,
        ...(iso && { day: dayOf(iso) }),
      })),
    /** One press takes it and the ones after it, unless the person said only this one. */
    step: (months: number): void =>
      kept.set((now) => ({
        fields: { ...now.fields, due: addMonths(charge.due, { months, day: now.day }) },
        stepped: months !== 0,
      })),
    dateChanged,
    amountChanged,
    after,
    sharable,
    scope,
    setReach: (next: "one" | "next"): void => kept.set({ reach: next }),
    wide,
    stays: wide ? staysWords(staysOf(ledger, { charge, what }), what) : null,
    ...chosen,
    next,
    changed:
      !sameFacts(next.charges, ledger.charges) || !sameFacts(next.enrollments, ledger.enrollments),
    why,
    setWhy: (next: DateReading): void => kept.set({ why: next }),
    facts: whyFacts({ before: ledger, more: more.ledger, wrong: wrong.ledger }, more.asked, today),
    reason,
    setReason: (next: string): void => kept.set({ reason: next }),
    length,
    ready: cents !== null && cents > 0 && reasonGiven(reason, length),
  };
}
type Form = ReturnType<typeof useEdit>;

/** Whom the change reaches, and what happens to the end of the enrollment. */
function reachWords({ moved, wide, count, fields, amountChanged }: Form): string {
  const amount =
    wide && amountChanged
      ? plural(
          count,
          [copyPt.ledgerNewAmountOne, copyPt.ledgerNewAmountMany],
          money(fields.cents ?? 0),
        )
      : "";
  return [moved ? movedWords(moved) : "", amount].filter(Boolean).join(" ");
}

/** The sentence of the history; saying that time was given already is the reason. */
function didWords(form: Form, label: string): string {
  const text = formatMessage(
    form.wide ? copyPt.ledgerDidChangeMany : copyPt.ledgerDidChange,
    label,
  );
  const why = form.asked.length > 0 ? WHY_LABEL[form.why] : "";
  return withReason(text, [why, form.reason.trim()].filter(Boolean).join("; "));
}

/** With money already in, another date or amount leaves something to receive or to give back. */
function MoneyIn({ charge, form }: { charge: Charge; form: Form }): ReactElement | null {
  const { today } = useStore();
  const row = form.next.charges.find(({ id }) => id === charge.id);
  if (!row || !isPaid(charge) || (!form.dateChanged && !form.amountChanged)) return null;
  const account = accountOf(form.next, row);
  const missing = takesMoney(account) ? expectedOn(account, today).total : 0;
  if (form.surplus === 0 && missing === 0) return null;
  return (
    <Notice>
      {form.surplus > 0
        ? formatMessage(copyPt.ledgerRecalcSurplus, money(form.surplus))
        : formatMessage(copyPt.ledgerRecalcMissing, money(missing))}
    </Notice>
  );
}

export function EditPanel({ charge, tabs }: { charge: Charge; tabs: ReactElement }): ReactElement {
  const { open, save } = useStore();
  const ledger = useLedger();
  const { enrollments } = ledger;
  const form = useEdit(charge);
  const [deed, setDeed] = useState<EditDeed | null>(null);
  const { fields, set, after, changed, next } = form;
  useProposal(changed && !deed ? next : null);
  if (deed) return <DeedPanel charge={charge} deed={deed} onBack={() => setDeed(null)} />;
  const reached = reachWords(form);
  return (
    <Panel
      {...(changed ? { action: copyPt.saveTransferToReview } : {})}
      // Whom it reaches is said beside the choice, and one sentence is enough.
      sentence={changed && !reached ? copyPt.ledgerInPencil : ""}
      note={
        <>
          <Subtitle charge={charge} fields={fields} />
          <Resumed kept={form.kept} />
        </>
      }
      onSubmit={() =>
        save(
          next,
          didWords(form, chargeLabel(charge)),
          () => open({ kind: "charge", id: charge.id, tab: "edit" }),
          { saved: form.kept.forget },
        )
      }
      ready={form.ready}
      saves
      title={copyPt.ledgerChangeCharge}
    >
      {tabs}
      <Agreement charge={charge} onUndo={() => setDeed("undo")} />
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
      <Field label={form.dateChanged ? copyPt.newDueDate : copyPt.dueDate}>
        {(id) => (
          <DueStep
            fixed={Boolean(charge.extended)}
            id={id}
            months={form.months}
            onCommit={form.setDue}
            onStep={form.step}
            value={fields.due}
          />
        )}
      </Field>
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
      {reached || form.stays ? (
        <p aria-live="polite" className={styles.quiet}>
          {[reached, form.stays].filter(Boolean).join(" ")}
        </p>
      ) : null}
      {form.asked.length > 0 ? (
        <WhyChanged {...form.facts} onChange={form.setWhy} value={form.why} />
      ) : null}
      <MoneyIn charge={charge} form={form} />
      {form.length > 0 ? (
        <div className={styles.enter}>
          <ReasonField onChange={form.setReason} value={form.reason} />
        </div>
      ) : null}
      <Words charge={charge} fields={fields} set={set} />
      <Identity charge={charge} fields={fields} set={set} />
      {isPaid(charge) ? null : (
        <OwnTerms
          base={fields.cents}
          charge={{ ...charge, own: fields.own }}
          enrollment={enrollmentOf(charge, enrollments)}
          onChange={(own) => set({ own })}
        />
      )}
      <Deeds charge={charge} onDeed={setDeed} />
    </Panel>
  );
}

/** Reactivating is done at once and can be undone; the others say what they do before. */
function Deeds({
  charge,
  onDeed,
}: {
  charge: Charge;
  onDeed: (deed: EditDeed) => void;
}): ReactElement {
  const { save, saving, today } = useStore();
  const ledger = useLedger();
  const reactivate = (): void => {
    const deed = { do: "reactivate" } as const;
    const next = editMany<LedgerFacts>(ledger, { ids: [charge.id], deed, today });
    save(next.ledger, formatMessage(copyPt.ledgerDidReactivate, chargeLabel(charge)));
  };
  return (
    <div className={styles.pair}>
      {charge.canceled ? (
        <Button disabled={saving} onClick={reactivate} size="sm" type="button" variant="ghost">
          {copyPt.ledgerReactivate}
        </Button>
      ) : null}
      {takesMoney(accountOf(ledger, charge)) ? (
        <Button onClick={() => onDeed("cancel")} size="sm" type="button" variant="ghost">
          {copyPt.ledgerCancelCharge}
        </Button>
      ) : null}
      <Button onClick={() => onDeed("remove")} size="sm" type="button" variant="destructive-ghost">
        {copyPt.delete}
      </Button>
    </div>
  );
}
