"use client";
import { useState, type ReactElement } from "react";
import { Button, Checkbox, Input } from "@lazuli/ui";
import { formatBRLFromCents as money, formatDateOnlyBR as date } from "~/lib/format";
import {
  addMonths,
  stretched,
  suggestEnrollment,
  type Charge,
  type LedgerFacts,
  type LedgerKind,
} from "@lazuli/domain/student-ledger";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import { Choice, DateBox, Field, MethodPick, Money, Pick } from "./inputs";
import { Panel } from "./panel";
import { useLedger, useNewIds, useProposal, useStore } from "./store";
import { enrollmentName, nameOf } from "./texts";
import styles from "./panel.module.css";

const KINDS: { id: LedgerKind; label: string }[] = [
  { id: "MATERIAL", label: copyPt.ledgerBook },
  { id: "ENROLLMENT_FEE", label: copyPt.ledgerEnrollmentFee },
  { id: "TUITION", label: copyPt.ledgerTuition },
  { id: "OTHER", label: copyPt.ledgerOther },
];
const MAX = 60;
const COUNT_DIGITS = 2;

type Form = {
  kind: LedgerKind;
  description: string;
  cents: number | null;
  due: string;
  count: string;
  /** Null follows the due date. */
  choice: string | null;
  paid: boolean;
  /** Empty and null follow the charge. */
  on: string;
  received: number | null;
  method: string | null;
};
function chargesOf(
  form: Form,
  {
    newId,
    enrollmentId,
    today,
  }: {
    newId: (index: number) => string;
    enrollmentId: string | null;
    today: string;
  },
): Charge[] {
  const { kind, description, due, paid, on, received, method } = form;
  const cents = form.cents ?? 0;
  const times = Math.min(MAX, Math.max(1, Number(form.count) || 1));
  return Array.from({ length: due ? times : 0 }, (_, index) => {
    const day = addMonths(due, index);
    return {
      id: newId(index + 1),
      kind,
      description,
      enrollmentId,
      due: day,
      cents,
      own: {},
      credits: [],
      // Only the first one: a row of installments is paid month by month.
      receipts:
        paid && index === 0
          ? [{ id: newId(0), on: on || day, cents: received ?? cents, method }]
          : [],
      settled: null,
      canceled: false,
      past: day < today,
    };
  });
}

export function AddPanel(): ReactElement {
  const { save, open, today } = useStore();
  const ledger = useLedger();
  const newId = useNewIds();
  const { enrollments } = ledger;
  const [form, setForm] = useState<Form>({
    kind: enrollments.length > 0 ? "MATERIAL" : "ENROLLMENT_FEE",
    description: "",
    cents: null,
    due: today,
    count: "1",
    choice: null,
    paid: false,
    on: "",
    received: null,
    method: "PIX",
  });
  const set = (patch: Partial<Form>): void => setForm((now) => ({ ...now, ...patch }));
  const { kind, cents, due } = form;
  const enrollmentId = (form.choice ?? suggestEnrollment(enrollments, due)?.id ?? "") || null;
  const rows = chargesOf(form, { newId, enrollmentId, today });
  const times = rows.length;
  const ready = cents !== null && cents > 0 && due !== "";
  const next = stretched<LedgerFacts>(
    { enrollments, charges: [...ledger.charges, ...rows] },
    enrollmentId,
  );
  useProposal(ready ? next : null);
  const each = money(cents ?? 0);
  const total = money((cents ?? 0) * times);
  const submit = (again: boolean): void => {
    const what = nameOf(form);
    save(
      next,
      times > 1
        ? formatMessage(copyPt.ledgerDidAddMany, what, times, each, total, date(due))
        : formatMessage(copyPt.ledgerDidAdd, what, each, date(due)),
      () => {
        if (again) set({ cents: null, received: null, description: "" });
        else open({ kind: "home" });
      },
    );
  };
  return (
    <Panel
      action={copyPt.ledgerAdd}
      aside={
        <Button
          disabled={!ready}
          onClick={() => submit(true)}
          size="sm"
          type="button"
          variant="ghost"
        >
          {copyPt.ledgerAddAnother}
        </Button>
      }
      note={copyPt.ledgerAddNote}
      onSubmit={() => submit(false)}
      ready={ready}
      // The amount is of each installment: the whole is said beside the button, before it counts.
      sentence={
        ready && times > 1
          ? formatMessage(copyPt.ledgerAddTotal, times, each, total, date(rows.at(-1)?.due))
          : null
      }
      title={copyPt.ledgerAddCharge}
    >
      <Choice
        hidden
        label={copyPt.ledgerKind}
        onChange={(value) => set({ kind: value })}
        options={KINDS}
        value={kind}
        wrap
      />
      <What form={form} set={set} times={times} />
      {enrollments.length > 0 ? (
        <Belongs enrollmentId={enrollmentId} form={form} set={set} />
      ) : null}
      <AlreadyPaid form={form} set={set} times={times} />
    </Panel>
  );
}

type PartProps = { form: Form; set: (patch: Partial<Form>) => void };

function What({ form, set, times }: PartProps & { times: number }): ReactElement {
  const book = form.kind === "MATERIAL";
  return (
    <div className={styles.grid}>
      <Field label={times > 1 ? copyPt.ledgerAmountEach : copyPt.ledgerAmount}>
        {(id) => (
          <Money autoFocus id={id} onChange={(cents) => set({ cents })} value={form.cents} />
        )}
      </Field>
      <Field label={times > 1 ? copyPt.ledgerFirstDue : copyPt.ledgerDue}>
        {(id) => <DateBox id={id} onCommit={(due) => set({ due })} value={form.due} />}
      </Field>
      <Field label={book ? copyPt.ledgerWhichBook : copyPt.ledgerDescription}>
        {(id) => (
          <Input
            id={id}
            onChange={(event) => set({ description: event.target.value })}
            placeholder={copyPt.ledgerOptional}
            size="sm"
            value={form.description}
          />
        )}
      </Field>
      <Field label={copyPt.ledgerHowMany}>
        {(id) => (
          <Input
            id={id}
            inputMode="numeric"
            onChange={(event) =>
              set({ count: event.target.value.replaceAll(/\D/gu, "").slice(0, COUNT_DIGITS) })
            }
            onFocus={(event) => event.currentTarget.select()}
            size="sm"
            value={form.count}
          />
        )}
      </Field>
    </div>
  );
}

function Belongs({
  form,
  set,
  enrollmentId,
}: PartProps & { enrollmentId: string | null }): ReactElement {
  const { enrollments } = useLedger();
  const suggested = form.choice === null ? enrollments.find(({ id }) => id === enrollmentId) : null;
  return (
    <Field
      hint={
        suggested
          ? formatMessage(copyPt.ledgerFallsIn, date(form.due), enrollmentName(suggested))
          : undefined
      }
      label={copyPt.ledgerEnrollment}
    >
      {(id) => (
        <Pick
          id={id}
          onChange={(choice) => set({ choice })}
          options={[
            { id: "", label: copyPt.ledgerNoEnrollment },
            ...enrollments.map((item) => ({
              id: item.id,
              label: `${enrollmentName(item)}, ${formatMessage(
                copyPt.ledgerFromTo,
                date(item.start),
                date(item.end),
              )}`,
            })),
          ]}
          value={enrollmentId ?? ""}
        />
      )}
    </Field>
  );
}

function AlreadyPaid({ form, set, times }: PartProps & { times: number }): ReactElement {
  return (
    <>
      <label className={styles.check}>
        <Checkbox checked={form.paid} onCheckedChange={(paid) => set({ paid })} />
        <span>{times > 1 ? copyPt.ledgerFirstPaid : copyPt.ledgerAlreadyPaid}</span>
      </label>
      {form.paid ? (
        <div className={`${styles.grid} ${styles.enter}`}>
          <Field label={copyPt.ledgerReceived}>
            {(id) => (
              <Money
                id={id}
                onChange={(received) => set({ received })}
                value={form.received ?? form.cents}
              />
            )}
          </Field>
          <Field label={copyPt.ledgerDayReceived}>
            {(id) => (
              <DateBox
                id={id}
                near={form.due}
                onCommit={(on) => set({ on })}
                value={form.on || form.due}
              />
            )}
          </Field>
          <Field label={copyPt.ledgerMethod} wide>
            {(id) => (
              <MethodPick id={id} onChange={(method) => set({ method })} value={form.method} />
            )}
          </Field>
        </div>
      ) : null}
    </>
  );
}
