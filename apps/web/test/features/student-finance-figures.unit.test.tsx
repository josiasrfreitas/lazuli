import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import { toastManager } from "@lazuli/ui";
import { NuqsTestingAdapter } from "nuqs/adapters/testing";
import { useState, type ReactElement } from "react";
import { mount, press, settle, type Wire } from "../support/trpc-dom.js";
import { PAYMENT_ROW } from "../support/payment-draft.js";

// Motion allowed, as in a browser: a tweened figure would start from zero here.
globalThis.matchMedia = (query) =>
  ({
    matches: false,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  }) as Partial<MediaQueryList> as MediaQueryList;

const { FinanceOverview } = await import("../../src/features/students/profile/finance-overview.js");
const { useStudentFinance } = await import("../../src/features/students/profile/finance-logic.js");
const { StudentFinanceSection } =
  await import("../../src/features/students/profile/student-finance.js");
const { ChargesTable } = await import("../../src/features/students/profile/student-charges.js");
const { TweenedValue } = await import("../../src/features/analytics/card-frame.js");

let unmount: (() => Promise<void>) | undefined;
afterEach(async () => {
  await unmount?.();
  unmount = undefined;
});

const STUDENT = "15300000-0000-4000-8000-000000000001";
const SUMMARY = {
  asOf: "2026-12-26",
  contracts: [],
  latestTermination: null,
  pendingRenewals: [],
  materialNeeds: [],
  installmentCount: 3,
  overdueCount: 2,
  overdueCents: 54_000,
  oldestOverdueDays: 40,
  debtState: "OVERDUE",
  outstandingCents: 229_000,
  nextDueDate: null,
  nextDueCents: 0,
  history: { settledCount: 0, lateCount: 0 },
};
const list = (rows: object[] = []): Wire => ({
  view: "all",
  rows,
  page: 1,
  pageCount: 1,
  total: rows.length,
});

type Profile = NonNullable<Parameters<typeof FinanceOverview>[0]["profile"]>;
const PROFILE = { id: STUDENT, contact: { fullName: "Aluna Exemplo" } } as Profile;

function Standing(): ReactElement {
  return <FinanceOverview state={useStudentFinance(STUDENT)} profile={PROFILE} />;
}

void it("shows the whole figures as soon as they arrive, never a count-up", async () => {
  unmount = await mount(<Standing />, (path) => ({
    data: path === "finance.studentSummary" ? SUMMARY : null,
  }));
  const figures = [...document.querySelectorAll("dd")].map((item) => item.textContent);
  assert.ok(figures.includes("R$\u00A0540,00"), figures.join(", "));
  assert.ok(figures.includes("R$\u00A02.290,00"), figures.join(", "));
});

void it("never shows one contract's rows as another's, nor all of them as one's", async () => {
  const seen: { scope: string; rows: string }[] = [];
  function Probe({ contractId, ready }: { contractId: string; ready?: boolean }): ReactElement {
    const state = useStudentFinance(STUDENT, { contractId, scopeReady: ready ?? true });
    const rows = state.data?.rows.map((row) => row.installmentId).join(",") ?? "";
    seen.push({ scope: ready === false ? "unknown" : contractId, rows });
    return <span />;
  }
  const first = "15300000-0000-4000-8000-00000000000a";
  const second = "15300000-0000-4000-8000-00000000000b";
  function Switcher(): ReactElement {
    const [step, setStep] = useState(0);
    return (
      <>
        <button type="button" onClick={() => setStep(step + 1)}>
          next
        </button>
        <Probe contractId={step === 0 ? first : second} ready={step < 2} />
      </>
    );
  }
  unmount = await mount(<Switcher />, (path, input) => ({
    data:
      path === "finance.installments"
        ? list([{ installmentId: (input as { contractId: string }).contractId }])
        : null,
  }));
  await settle(() => press("next"));
  await settle(() => press("next"));
  assert.ok(seen.some((render) => render.scope === second && render.rows === second));
  for (const { scope, rows } of seen) assert.ok(rows === "" || rows === scope, `${scope}: ${rows}`);
});

const terminatedContract = (year: number): object => ({
  id: `contract-${year}`,
  startsOn: `${year}-01-10`,
  endsOn: `${year}-12-09`,
  status: "TERMINATED",
  orderIds: [`order-${year}`, `settlement-${year}`],
});

const chargeOf = (orderId: string): object => ({ ...PAYMENT_ROW, installmentId: orderId, orderId });

void it("keeps the charges of every contract on screen when no contract covers today", async () => {
  const period = {
    key: "2026.2",
    name: "2026.2",
    current: true,
    startDate: "2026-07-01",
    endDate: "2026-12-31",
    classes: [],
    contracts: [],
  };
  const past = { ...period, key: "old", current: false, startDate: "2024-01-01" };
  const book = {
    orderId: "order-2024",
    contractId: "contract-2024",
    name: "Livro Exemplo",
    inUse: true,
    rows: [],
  };
  const answers: Record<string, Wire> = {
    "finance.studentSummary": SUMMARY,
    "finance.studentPeriods": [
      { ...past, contracts: [terminatedContract(2024), terminatedContract(2025)] },
      period,
    ],
    "finance.studentBooks": { groups: [book], planned: [], suggestedStageId: null },
    "finance.installments": list(
      ["order-2024", "order-2025", "settlement-2025"].map((id) => chargeOf(id)),
    ),
  };
  unmount = await mount(
    <NuqsTestingAdapter>
      <StudentFinanceSection id={STUDENT} />
    </NuqsTestingAdapter>,
    (path) => ({ data: answers[path] ?? null }),
  );
  assert.ok(document.querySelector("#student-charges-heading"));
  const rows = [...document.querySelectorAll("tbody tr")].map((row) => row.textContent ?? "");
  const listed = rows.slice(-3);
  assert.match(listed[0]!, /10\/01\/2024 – 09\/12\/2024 · Rescindido/);
  assert.match(listed[1]!, /10\/01\/2025 – 09\/12\/2025 · Rescindido/);
  assert.match(listed[2]!, /10\/01\/2025 – 09\/12\/2025 · Rescindido/);
  assert.match(
    document.querySelector("li")?.textContent ?? "",
    /Livro Exemplo.*10\/01\/2024 – 09\/12\/2024 · Rescindido/,
  );
});

void it("confirms a payment registered from the student record", async () => {
  const titles: Parameters<typeof toastManager.add>[0]["title"][] = [];
  const add = toastManager.add;
  toastManager.add = (({ title }: Parameters<typeof add>[0]) => {
    titles.push(title);
    return "toast";
  }) as typeof add;
  function Record(): ReactElement {
    const state = useStudentFinance(STUDENT);
    return (
      <button
        type="button"
        onClick={() => state.registered({ names: ["Ana Lima"], amountCents: 23_000 })}
      >
        pay
      </button>
    );
  }
  try {
    unmount = await mount(<Record />, () => ({ data: list() }));
    await settle(() => press("pay"));
    await settle();
    assert.deepEqual(titles, ["Pagamento registrado: Ana Lima, R$\u00A0230,00."]);
  } finally {
    toastManager.add = add;
  }
});

void it("never counts money up, from the shared tween either", async () => {
  unmount = await mount(
    <TweenedValue value={54_000} format={(cents) => `R$ ${Math.round(cents)}`} />,
    () => ({ data: null }),
  );
  assert.equal(document.querySelector('[aria-hidden="true"]')?.textContent, "R$ 54000");
});

void it("shows an empty filter as a message, without a grid that slides sideways", async () => {
  const state = {
    query: { isError: false, isFetching: false, isPending: false },
    data: list(),
    page: 1,
    setPage: () => {},
  } as object as Parameters<typeof ChargesTable>[0]["state"];
  const handlers = {} as Parameters<typeof ChargesTable>[0]["handlers"];
  unmount = await mount(<ChargesTable state={state} handlers={handlers} />, () => ({ data: null }));
  assert.match(document.body.textContent, /Nenhum resultado encontrado/);
  assert.equal(document.querySelector("table"), null);
});
