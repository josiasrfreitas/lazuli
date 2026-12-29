"use client";
import { useId, useState, type ReactElement } from "react";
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
  type ChargeFields,
  type DateReading,
  type Edited,
  type Kept,
  type LedgerFacts,
  termOf,
  withOwnTerm,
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
import { DiscountWhy, titleGiven } from "./discount-title";
import {
  Asked,
  ReasonField,
  hasOwnDiscount,
  reasonGiven,
  reasonLength,
  saidWhy,
  withDiscountReason,
  withReason,
} from "./reason";
import { Resumed } from "./resumed";
import { staysWords } from "./stays";
import { useLedger, useProposal, useStore } from "./store";
import { unfitCharge, type UnfitCharge } from "./terms-fit";
import { chargeLabel, movedWords, plural, thisCharge, unfitWords, type Told } from "./texts";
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
  /** What the discount of this charge alone is called. */
  title: string;
  reason: string;
};
type Work = {
  dateChanged: boolean;
  amountChanged: boolean;
  /** The ones after it that could change with it. */
  after: Charge[];
  sharable: boolean;
  scope: "one" | "next";
  wide: boolean;
  more: Edited<LedgerFacts>;
  wrong: Edited<LedgerFacts>;
};
const changesOf = (
  charge: Charge,
  { due, cents }: Fields,
): Pick<Work, "dateChanged" | "amountChanged"> => ({
  dateChanged: due !== "" && due !== charge.due,
  amountChanged: cents !== null && cents !== charge.cents,
});
/** What the form asks a name for, which is also all that the name is given to. */
function isNamed(
  { enrollments }: LedgerFacts,
  { charge, own }: { charge: Charge; own: Charge["own"] },
): boolean {
  const enrollment = enrollmentOf(charge, enrollments);
  if (hasOwnDiscount({ charge: { ...charge, own }, enrollment })) return true;
  const agreed = termOf({ charge: { ...charge, own: {} }, enrollment }, "discount") ?? 0;
  // Named once, it keeps the name below what was agreed; the same as agreed is not its own.
  return Boolean(charge.discountTitle && own.discount && own.discount !== agreed);
}
const factsOf = (
  ledger: LedgerFacts,
  { charge, typed: { fields, day, title } }: { charge: Charge; typed: Typed },
): ChargeFields => ({
  ...fields,
  discountTitle: (isNamed(ledger, { charge, own: fields.own }) && title.trim()) || undefined,
  due: fields.due || charge.due,
  cents: fields.cents ?? 0,
  ofDay: day,
  enrollmentId: fields.enrollmentId || null,
});
/** What was typed does to the charges, in each reading of a due date that changes. */
function workOf(
  ledger: LedgerFacts,
  { charge, typed, today }: { charge: Charge; typed: Typed; today: string },
): Work {
  const { fields, reach, stepped } = typed;
  const { dateChanged, amountChanged } = changesOf(charge, fields);
  const after = followersOf(ledger, charge);
  const sharable = (dateChanged || amountChanged) && after.length > 0 && !isPaid(charge);
  const edit = (isWide: boolean, reading: DateReading): Edited<LedgerFacts> =>
    editCharge<LedgerFacts>(ledger, {
      id: charge.id,
      fields: factsOf(ledger, { charge, typed }),
      reach: isWide ? "next" : "one",
      reading,
      today,
    });
  // Moving to another month moves the plan; an overdue one going ahead is usually only about it.
  const movesPlan = (): boolean =>
    stepped ||
    (monthKey(fields.due) !== monthKey(charge.due) && edit(false, "more").asked.length === 0);
  const scope = reach ?? (dateChanged && movesPlan() ? "next" : "one");
  const wide = sharable && scope === "next";
  const more = edit(wide, "more");
  const wrong = more.asked.length > 0 ? edit(wide, "wrong") : more;
  return { dateChanged, amountChanged, after, sharable, scope, wide, more, wrong };
}

type Form = Omit<Work, "more" | "wrong"> &
  Pick<Edited<LedgerFacts>, "asked" | "surplus" | "moved" | "count"> &
  Pick<Typed, "fields" | "why" | "title" | "reason"> & {
    typing: ReturnType<typeof useKept<Typed>>;
    set: (patch: Partial<Fields>) => void;
    months: number;
    setDue: (iso: string) => void;
    /** One press takes it and the ones after it, unless the person said only this one. */
    step: (months: number) => void;
    stays: string | null;
    next: LedgerFacts;
    /** A term that does not fit in the amount, of this one or of one that changes with it. */
    unfit: UnfitCharge | null;
    changed: boolean;
    facts: ReturnType<typeof whyFacts>;
    discount: Discount;
    /** How long the reason of another amount has to be; nothing when none is asked. */
    length: number;
    ready: boolean;
  };
function useTyped(charge: Charge): ReturnType<typeof useKept<Typed>> {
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
  return useKept<Typed>(
    { owner: ledger.studentId, key: editKey(charge.id), seen: saved, inMemory: true },
    {
      fields: saved,
      reach: null,
      day: dayOfDue(ledger.charges, charge),
      stepped: false,
      why: "more",
      title: charge.discountTitle ?? "",
      reason: "",
    },
  );
}
/** The whole state of the panel: what was typed, what it means and what it leaves behind. */
function useEdit(charge: Charge): Form {
  const { today } = useStore();
  const ledger = useLedger();
  const typing = useTyped(charge);
  const { set: keep, value: typed } = typing;
  const { fields, why, title, reason } = typed;
  const { more, wrong, ...work } = workOf(ledger, { charge, typed, today });
  const { ledger: next, asked, surplus, moved, count } = why === "more" ? more : wrong;
  const unfit = unfitCharge(ledger, next);
  const what = work.dateChanged ? "date" : "cents";
  const discount = discountOf(ledger, { charge, typed });
  const length = work.amountChanged ? reasonLength("cents", { ledger, rows: [charge] }) : 0;
  return {
    ...work,
    typing,
    fields,
    set: (patch) => keep((now) => ({ fields: { ...now.fields, ...patch } })),
    months: fields.due ? monthsBetween(charge.due, fields.due) : 0,
    setDue: (iso) =>
      keep((now) => ({
        fields: { ...now.fields, due: iso },
        stepped: false,
        ...(iso && { day: dayOf(iso) }),
      })),
    step: (months) =>
      keep((now) => ({
        fields: { ...now.fields, due: addMonths(charge.due, { months, day: now.day }) },
        stepped: months !== 0,
      })),
    stays: work.wide ? staysWords(staysOf(ledger, { charge, what }), what) : null,
    next,
    unfit,
    asked,
    surplus,
    moved,
    count,
    changed: hasMoved(next, ledger),
    why,
    facts: whyFacts(
      { before: ledger, more: more.ledger, wrong: wrong.ledger },
      { asked: more.asked, today },
    ),
    title,
    reason,
    discount,
    length,
    ready: hasAmount(fields) && !unfit && !discount.lacksTitle && reasonGiven(reason, length),
  };
}

type Discount = {
  /** There is one of this charge alone, which has a name. */
  isOwn: boolean;
  /** More is let go of it than before. */
  isMore: boolean;
  isRenamed: boolean;
  lacksTitle: boolean;
};
function discountOf(
  ledger: LedgerFacts,
  { charge, typed: { fields, title } }: { charge: Charge; typed: Typed },
): Discount {
  const enrollment = enrollmentOf(charge, ledger.enrollments);
  const after = { charge: { ...charge, own: fields.own }, enrollment };
  const isMore =
    (termOf(after, "discount") ?? 0) > (termOf({ charge, enrollment }, "discount") ?? 0);
  const isOwn = isNamed(ledger, { charge, own: fields.own });
  // One from before titles stays without a name until it grows.
  const isNeeded = isMore || charge.discountTitle !== undefined;
  return {
    isOwn,
    isMore,
    isRenamed: isOwn && title.trim() !== (charge.discountTitle ?? ""),
    lacksTitle: isOwn && !titleGiven(title, isNeeded),
  };
}
const hasMoved = (next: LedgerFacts, ledger: LedgerFacts): boolean =>
  !sameFacts(next.charges, ledger.charges) || !sameFacts(next.enrollments, ledger.enrollments);
const hasAmount = ({ cents }: Fields): boolean => cents !== null && cents > 0;

/** Whom the change reaches, and what happens to the end of the enrollment. */
function reachWords({ moved, wide, count, fields, amountChanged }: Form): string {
  const amount =
    wide && amountChanged
      ? plural(count, [
          copyPt.ledgerNewAmountOne,
          copyPt.ledgerNewAmountMany,
          money(fields.cents ?? 0),
        ])
      : "";
  return [moved ? movedWords(moved) : "", amount].filter(Boolean).join(" ");
}

/** The sentence of the history; saying that time was given already is the reason. */
function didWords(form: Form, label: string): string {
  const text = formatMessage(
    form.wide ? copyPt.ledgerDidChangeMany : copyPt.ledgerDidChange,
    label,
  );
  const { discount, title } = form;
  const hasName = title.trim() !== "" && discount.isOwn && (discount.isMore || discount.isRenamed);
  const why = form.asked.length > 0 ? WHY_LABEL[form.why] : "";
  // What was written for something that is no longer there is not a reason.
  const reason = form.length > 0 || discount.isMore ? form.reason.trim() : "";
  const told = discount.isMore ? withDiscountReason : withReason;
  return told(
    hasName ? formatMessage(copyPt.ledgerDidTitled, text, title.trim()) : text,
    [why, reason].filter(Boolean).join("; "),
  );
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

/** Beside the button: why it is off, or that the result is in the list. */
function sentenceOf(
  { unfit, changed, discount }: Form,
  { id, reached, told }: { id: string; reached: string; told: Told },
): string {
  // One of the next ones is told by its name.
  if (unfit)
    return unfit.charge.id === id
      ? unfitWords(unfit)
      : `${chargeLabel(unfit.charge, told)}: ${unfitWords(unfit)}`;
  if (discount.lacksTitle) return copyPt.ledgerDiscountNeedsTitle;
  // Whom it reaches is said beside the choice, and one sentence is enough.
  return changed && !reached ? copyPt.ledgerInPencil : "";
}

const isOf = ({ id }: Charge, unfit: UnfitCharge | null): UnfitCharge | null =>
  unfit?.charge.id === id ? unfit : null;

export function EditPanel({ charge, tabs }: { charge: Charge; tabs: ReactElement }): ReactElement {
  const { open, save } = useStore();
  const ledger = useLedger();
  const { enrollments } = ledger;
  const form = useEdit(charge);
  const [deed, setDeed] = useState<EditDeed | null>(null);
  const [writing, setWriting] = useState(false);
  const unfit = writing ? null : form.unfit;
  const { fields, set, typing, changed, next } = form;
  useProposal(changed && !deed ? next : null);
  if (deed) return <DeedPanel charge={charge} deed={deed} onBack={() => setDeed(null)} />;
  const reached = reachWords(form);
  return (
    <Panel
      {...(changed ? { action: copyPt.saveTransferToReview } : {})}
      sentence={sentenceOf({ ...form, unfit }, { id: charge.id, reached, told: ledger })}
      note={
        <>
          <Subtitle charge={charge} fields={fields} />
          <Resumed kept={typing} />
        </>
      }
      onSubmit={() =>
        save(next, {
          text: didWords(form, chargeLabel(charge, ledger)),
          after: () => open({ kind: "charge", id: charge.id, tab: "edit" }),
          extras: { ...(form.discount.isMore && saidWhy(form.reason)), saved: typing.forget },
        })
      }
      onTyping={setWriting}
      ready={form.ready}
      saves
      title={copyPt.ledgerChangeCharge}
    >
      {tabs}
      <Agreement charge={charge} onUndo={() => setDeed("undo")} />
      <AmountAndDate charge={charge} form={form} />
      <Reach form={form} reached={reached} />
      <WhyAmount form={form} />
      {form.asked.length > 0 ? (
        <WhyChanged {...form.facts} onChange={(why) => typing.set({ why })} value={form.why} />
      ) : null}
      <MoneyIn charge={charge} form={form} />
      <Words charge={charge} fields={fields} set={set} />
      <Identity charge={charge} fields={fields} set={set} />
      {isPaid(charge) ? (
        // The terms are settled, and only a name can still be another.
        charge.discountTitle && <DiscountName form={form} />
      ) : (
        <OwnTerms
          base={fields.cents}
          charge={{ ...charge, own: fields.own }}
          enrollment={enrollmentOf(charge, enrollments)}
          onChange={(own) => set({ own })}
          onTerm={(name, cents) =>
            set({ own: withOwnTerm(accountOf(ledger, charge), { own: fields.own, name, cents }) })
          }
          unfit={isOf(charge, unfit)}
        >
          <DiscountName form={form} />
        </OwnTerms>
      )}
      <Deeds charge={charge} onDeed={setDeed} />
    </Panel>
  );
}

/** What the discount of this charge alone is called, while there is one. */
function DiscountName({ form }: { form: Form }): ReactElement | null {
  if (!form.discount.isOwn) return null;
  return (
    <DiscountWhy
      asksReason={form.discount.isMore && form.length === 0}
      onChange={form.typing.set}
      value={form}
    />
  );
}

/** Another amount of a contract says why. */
function WhyAmount({ form }: { form: Form }): ReactElement | null {
  if (form.length <= 0) return null;
  return (
    <Asked>
      <ReasonField onChange={(reason) => form.typing.set({ reason })} value={form.reason} />
    </Asked>
  );
}

function AmountAndDate({ charge, form }: { charge: Charge; form: Form }): ReactElement {
  const { fields, set } = form;
  return (
    <>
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
    </>
  );
}

/** Whether the ones after it change too, and what becomes of them. */
function Reach({ form, reached }: { form: Form; reached: string }): ReactElement {
  const { typing, after } = form;
  return (
    <>
      {form.sharable ? (
        <div className={styles.enter}>
          <Choice
            label={copyPt.ledgerAppliesTo}
            onChange={(reach) => typing.set({ reach })}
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
    </>
  );
}

/**
 * Apart from the form, since each one is about the whole charge. Reactivating is done at once and
 * can be undone; the others say what they do before.
 */
function Deeds({
  charge,
  onDeed,
}: {
  charge: Charge;
  onDeed: (deed: EditDeed) => void;
}): ReactElement {
  const { save, saving, today } = useStore();
  const ledger = useLedger();
  const titleId = useId();
  const reactivate = (): void => {
    const deed = { do: "reactivate" } as const;
    const next = editMany<LedgerFacts>(ledger, { ids: [charge.id], deed, today });
    save(next.ledger, {
      text: formatMessage(copyPt.ledgerDidReactivate, chargeLabel(charge, ledger)),
    });
  };
  return (
    <section aria-labelledby={titleId} className={styles.section}>
      <h3 id={titleId}>{thisCharge(charge, ledger)}</h3>
      <div className={styles.pair}>
        {charge.canceled ? (
          <Button
            disabled={saving}
            onClick={reactivate}
            size="sm"
            type="button"
            variant="secondary"
          >
            {copyPt.ledgerReactivate}
          </Button>
        ) : null}
        {takesMoney(accountOf(ledger, charge)) ? (
          <Button onClick={() => onDeed("cancel")} size="sm" type="button" variant="secondary">
            {copyPt.ledgerCancelCharge}
          </Button>
        ) : null}
        <Button
          onClick={() => onDeed("remove")}
          size="sm"
          type="button"
          variant="destructive-outline"
        >
          {copyPt.delete}
        </Button>
      </div>
    </section>
  );
}
