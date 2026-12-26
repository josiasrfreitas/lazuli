import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import { toastManager } from "@lazuli/ui";
import { NuqsTestingAdapter } from "nuqs/adapters/testing";
import { useState, type ReactElement } from "react";
import { mount, press, settle, type Wire } from "../support/trpc-dom.js";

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
const { useAnnouncePayment } = await import("../../src/features/installments/announce-payment.js");
const { trpc } = await import("../../src/lib/trpc.js");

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

void it("keeps the student's charges on screen for a period without a contract", async () => {
  const period = {
    key: "2026.2",
    name: "2026.2",
    current: true,
    startDate: "2026-07-01",
    endDate: "2026-12-31",
    classes: [],
    contracts: [],
  };
  const answers: Record<string, Wire> = {
    "finance.studentSummary": SUMMARY,
    "finance.studentPeriods": [period],
    "finance.studentBooks": { groups: [], planned: [], suggestedStageId: null },
    "finance.installments": list(),
  };
  unmount = await mount(
    <NuqsTestingAdapter>
      <StudentFinanceSection id={STUDENT} />
    </NuqsTestingAdapter>,
    (path) => ({ data: answers[path] ?? null }),
  );
  assert.ok(document.querySelector("#student-charges-heading"));
  assert.match(document.body.textContent ?? "", /as cobranças do aluno em todos os contratos/);
});

void it("says the payment is in only after the list shows it", async () => {
  let paid = false;
  const atToast: string[] = [];
  const add = toastManager.add;
  toastManager.add = () => {
    atToast.push(document.querySelector("output")?.textContent ?? "");
    return "toast";
  };
  function Listing(): ReactElement {
    const query = trpc.finance.installments.useQuery({ view: "all", page: 1, pageSize: 25 });
    const announce = useAnnouncePayment();
    return (
      <>
        <output>{query.data?.view === "all" ? `${query.data.total}` : ""}</output>
        <button
          type="button"
          onClick={() => void announce({ names: ["Ana Lima"], amountCents: 23_000 })}
        >
          pay
        </button>
      </>
    );
  }
  try {
    unmount = await mount(<Listing />, () => ({ data: list(paid ? [] : [{}]) }));
    paid = true;
    await settle(() => press("pay"));
    await settle();
    assert.deepEqual(atToast, ["0"]);
  } finally {
    toastManager.add = add;
  }
});
