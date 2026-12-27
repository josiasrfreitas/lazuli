import assert from "node:assert/strict";
import { after, it } from "node:test";
import { JSDOM } from "jsdom";
import { act, type ReactElement } from "react";

import { addCalendarMonths } from "@lazuli/domain";

const { window } = new JSDOM("<body></body>");
Object.assign(globalThis, {
  window,
  document: window.document,
  IS_REACT_ACT_ENVIRONMENT: true,
});
after(() => window.close());

const { createRoot } = await import("react-dom/client");
const { formatDateOnlyBR, toDateOnlySaoPaulo } = await import("../../src/lib/format");
const { useContractFormState } = await import("../../src/features/contracts/new-contract-state");
const { useDefaultFirstDueDate } =
  await import("../../src/features/students/new-student/new-student-state");
const { suggestedContractStart } =
  await import("../../src/features/students/new-student/new-student-prefill");

type State = ReturnType<typeof useContractFormState>;
const today = toDateOnlySaoPaulo(new Date());
const inMonths = (months: number): string => addCalendarMonths(today, months);

/** The contract step as it runs: the start arrives when the queries answer. */
function mounted(): {
  show: (start: string | undefined) => Promise<void>;
  type: (name: "firstDueDate" | "billingFirstDueDate", iso: string) => Promise<void>;
  dates: () => (string | undefined)[];
} {
  const seen: State[] = [];
  function Step({ start }: { start: string | undefined }): ReactElement {
    const state = useContractFormState(true, { suggestedStart: start });
    useDefaultFirstDueDate(true, { ...state, suggestedStart: start });
    seen.push(state);
    return <div />;
  }
  const root = createRoot(window.document.body);
  const last = (): State => seen.at(-1)!;
  const run = (work: () => void): Promise<void> =>
    act(async () => {
      work();
      await Promise.resolve();
    });
  return {
    show: (start) => run(() => root.render(<Step start={start} />)),
    type: (name, iso) => run(() => last().change(name, formatDateOnlyBR(iso))),
    dates: () => [last().fields.firstDueDate, last().fields.billingFirstDueDate],
  };
}
const br = (...dates: string[]): string[] => dates.map((date) => formatDateOnlyBR(date));

void it("moves the start and the first charge when the entry date loads late", async () => {
  const step = mounted();
  await step.show(undefined);
  assert.deepEqual(step.dates(), br(today, inMonths(1)));
  await step.show(inMonths(3));
  assert.deepEqual(step.dates(), br(inMonths(3), inMonths(3)));
});

void it("keeps the first charge when staff type another start or their own date", async () => {
  const step = mounted();
  await step.show(inMonths(3));
  await step.type("firstDueDate", inMonths(4));
  assert.deepEqual(step.dates(), br(inMonths(4), inMonths(3)));
  await step.type("billingFirstDueDate", inMonths(2));
  await step.type("firstDueDate", inMonths(5));
  await step.show(inMonths(6));
  assert.deepEqual(step.dates(), br(inMonths(5), inMonths(2)));
});

void it("starts the contract on the saved entry until the destination changes", () => {
  type Pending = Parameters<typeof suggestedContractStart>[1]["pending"];
  const pending = (firstEntryOn: string, futurePlacement: object | null): Pending =>
    ({
      firstEntryOn,
      futurePlacement,
      enrollment: null,
      lead: null,
      undatedIntake: null,
    }) as Pending;
  const next = { entryPeriod: "NEXT", selectedId: "plan", stageId: "e1" } as const;
  const waiting = pending("2027-03-10", { planId: "plan", stageId: "e1" });
  const known = {
    today: "2026-12-26",
    periodStart: "2027-02-21",
    classStart: undefined,
    pending: waiting,
  };
  assert.equal(suggestedContractStart(next, known), "2027-03-10");
  const other = { ...next, selectedId: "other" };
  assert.equal(suggestedContractStart(other, known), "2027-02-21");
  assert.equal(suggestedContractStart(other, { ...known, classStart: "2027-03-01" }), "2027-03-01");
  // In the semester under way the entry may still be ahead.
  const now = { entryPeriod: "CURRENT", selectedId: "", stageId: null } as const;
  const ahead = { ...known, periodStart: "2026-09-05", pending: pending("2027-01-11", null) };
  assert.equal(suggestedContractStart(now, ahead), "2027-01-11");
  const studying = { ...ahead, pending: pending("2026-09-05", null) };
  assert.equal(suggestedContractStart(now, studying), undefined);
  assert.equal(suggestedContractStart(now, { ...known, pending: undefined }), undefined);
});
