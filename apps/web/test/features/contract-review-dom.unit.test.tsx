import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import { useQueryClient } from "@tanstack/react-query";
import type { ReactElement } from "react";
import {
  mount,
  press,
  settle,
  type,
  waitFor,
  type Answer,
  type Wire,
} from "../support/trpc-dom.js";

// jsdom has no CSS.escape, which the dialog uses to focus its first field; these names need none.
Object.assign(globalThis, { CSS: { escape: (name: string) => name } });

const { ContractEditorDialog } =
  await import("../../src/features/students/profile/contract-editor-dialog.js");
const { agreedChange, withAgreedAmount } =
  await import("../../src/features/students/profile/contract-agreed-amount.js");
const { startSchedule } =
  await import("../../src/features/students/profile/contract-schedule-model.js");
const { RestructureReview, RestructureWarnings } =
  await import("../../src/features/students/profile/contract-restructure-review.js");

let unmount: (() => Promise<void>) | undefined;
afterEach(async () => {
  await unmount?.();
  unmount = undefined;
});

const CONTRACT = "00000000-0000-4000-8000-0000000000c1";
const id = (value: number): string => `00000000-0000-4000-8000-00000000000${value}`;
const terms = {
  baseMonthlyAmountCents: 20_000,
  scholarshipPct: 0,
  monthlyAmountCents: 20_000,
  punctualityDiscountPct: 0,
  interestRatePctMonthly: 1,
  fixedLateFeeCents: 0,
  cancellationFeePct: 30,
  tuitionCeilingCents: 20_000,
  maximumDiscountPct: 20,
  standardPunctualityDiscountPct: 0,
  scholarshipAgreement: null,
  fixedDiscountCents: null,
  pricedByTotal: false,
};
const EMPTY_SCHEDULE = {
  orderId: null,
  dueDay: null,
  endsOn: "2026-12-31",
  fixedDiscountCents: 0,
  rows: [],
};
const page = (): string => document.body.textContent.replaceAll("\u00A0", " ");

/** The app keeps answers for 30 seconds; the test client does not unless told to. */
function CachedEditor(): ReactElement {
  useQueryClient().setDefaultOptions({ queries: { retry: false, staleTime: 30_000 } });
  return (
    <ContractEditorDialog
      contractId={CONTRACT}
      name="01/01/2026 a 31/12/2026"
      today="2026-02-01"
      onClose={() => {}}
    />
  );
}

void it("shows a tuition below the minimum before confirming, from a fresh preview each time", async () => {
  let previews = 0;
  const answer: Answer = (path) => {
    if (path === "finance.contractTerms") return { data: terms };
    if (path === "finance.contractRestructureSchedule") return { data: EMPTY_SCHEDULE };
    if (path !== "finance.previewContractRestructure") return { refused: `Unexpected ${path}` };
    previews += 1;
    return {
      data: {
        contractId: CONTRACT,
        version: `v${previews}`,
        startsOn: null,
        endsOn: null,
        resultingEndsOn: null,
        resultingDurationMonths: 12,
        shift: null,
        orders: [],
        terms: {
          before: terms,
          after: { ...terms, baseMonthlyAmountCents: 10_000, monthlyAmountCents: 10_000 },
        },
        warnings: [{ code: "BELOW_FLOOR", baseCents: 10_000, floorCents: 16_000 }],
      },
    };
  };
  unmount = await mount(<CachedEditor />, answer);
  await waitFor("the contract loads", () => page().includes("Condições"));
  await settle(() => press("Condições"));
  await waitFor("the terms", () => document.querySelector("#baseMonthlyAmountCents") !== null);
  await settle(() => type("#baseMonthlyAmountCents", "100,00"));
  await settle(() => press("Revisar mudanças"));
  await waitFor("the review", () => page().includes("Confira antes de confirmar"));
  assert.match(page(), /mensalidade de R\$ 100,00 fica abaixo do mínimo da escola, R\$ 160,00/);
  await settle(() => press("Voltar"));
  await waitFor("the form again", () => document.querySelector("#baseMonthlyAmountCents") !== null);
  await settle(() => press("Revisar mudanças"));
  await waitFor("the second review", () => page().includes("Confira antes de confirmar"));
  assert.equal(previews, 2);
});

const installment = (value: number, patch: object = {}): object => ({
  installmentId: id(value),
  orderId: id(9),
  sequenceNumber: value,
  dueDate: `2026-0${value}-10`,
  amountCents: 20_000,
  nominalCents: 20_000,
  openPrincipalCents: 20_000,
  chargesCents: 0,
  paidCents: 0,
  waived: false,
  kept: null,
  ...patch,
});
const amountOf = (value: number): string =>
  document.querySelector<HTMLInputElement>(`[name="amount-${id(value)}"]`)?.value ?? "";
const refused = "Confira a nova data de término do contrato.";

for (const moment of ["review", "save"] as const)
  void it(`offers the current contract when another tab saved first, found at the ${moment}`, async () => {
    const paid = { openPrincipalCents: 0, amountCents: 18_000, paidCents: 18_000, kept: "PAID" };
    const schedule = { ...EMPTY_SCHEDULE, orderId: id(9), dueDay: 10 };
    const opened = { ...schedule, rows: [installment(3, paid), installment(4), installment(5)] };
    const saved = { ...opened, rows: [...opened.rows.slice(0, 2), installment(6)] };
    let now = opened;
    unmount = await mount(<CachedEditor />, (path) => {
      if (path === "finance.contractTerms") return { data: terms };
      if (path === "finance.contractRestructureSchedule") return { data: now };
      if (path === "finance.confirmContractRestructure") {
        now = saved;
        return { refused, code: "CONFLICT" };
      }
      if (path !== "finance.previewContractRestructure") return { refused: `Unexpected ${path}` };
      return {
        data: {
          contractId: CONTRACT,
          version: "v1",
          startsOn: null,
          endsOn: "2026-12-31",
          resultingEndsOn: "2026-12-31",
          resultingDurationMonths: 12,
          shift: null,
          orders: [],
          terms: { before: terms, after: terms },
          warnings: [],
        },
      };
    });
    await waitFor("the installments", () => amountOf(4) !== "");
    assert.match(page(), /Já pagoR\$ 180,00Em aberto, sem encargosR\$ 400,00/);
    await settle(() => type(`[name="amount-${id(4)}"]`, "15000"));
    if (moment === "review") now = saved;
    await settle(() => press("Revisar mudanças"));
    if (moment === "save") {
      await waitFor("the review", () => page().includes("Salvar"));
      await settle(() => press("Salvar mudanças"));
    }
    await waitFor("the notice", () => page().includes("Este contrato mudou depois"));
    assert.doesNotMatch(page(), /Confira a nova data/);
    await settle(() => press("Atualizar contrato"));
    await waitFor("the current installments", () => amountOf(6) !== "");
    assert.equal(amountOf(5), "");
    assert.match(amountOf(4).replaceAll("\u00A0", " "), /150,00/);
    assert.match(page(), /Confira o que você digitou antes de salvar/);
  });

for (const { name, fixed, after, expected } of [
  { name: "takes the on-time discount", fixed: 0, after: 21_000, expected: ["207,00", "210,00"] },
  {
    name: "comes over a fixed discount",
    fixed: 1_000,
    after: 21_000,
    expected: ["198,00", "200,00"],
  },
  { name: "leaves the same price", fixed: 0, after: 20_700, expected: null },
  { name: "leaves nothing to pay", fixed: 0, after: 0, expected: null },
])
  void it(`a scholarship that ${name} says what paying on time becomes`, async () => {
    const before = { ...terms, baseMonthlyAmountCents: 23_000, monthlyAmountCents: 23_000 };
    const agreed = { ...before, punctualityDiscountPct: 10 };
    unmount = await mount(<CachedEditor />, (path) => {
      if (path === "finance.contractTerms") return { data: agreed };
      if (path === "finance.contractRestructureSchedule")
        return { data: { ...EMPTY_SCHEDULE, fixedDiscountCents: fixed } };
      if (path !== "finance.previewContractRestructure") return { refused: `Unexpected ${path}` };
      return {
        data: {
          contractId: CONTRACT,
          version: "v1",
          startsOn: null,
          endsOn: null,
          resultingEndsOn: null,
          resultingDurationMonths: 12,
          shift: null,
          orders: [],
          terms: {
            before: agreed,
            after: { ...agreed, monthlyAmountCents: after, punctualityDiscountPct: 0 },
          },
          warnings: [],
        },
      };
    });
    await waitFor("the contract loads", () => page().includes("Condições"));
    await settle(() => press("Condições"));
    await waitFor("the terms", () => document.querySelector("#scholarshipPct") !== null);
    await settle(() => type("#scholarshipPct", "20,00"));
    await settle(() => press("Revisar mudanças"));
    await waitFor("the review", () => page().includes("Salvar mudanças"));
    if (expected)
      assert.ok(
        page().includes(
          `Pagando em dia, a mensalidade vai de R$ ${expected[0]} para R$ ${expected[1]}.`,
        ),
        page(),
      );
    else assert.doesNotMatch(page(), /Pagando em dia/);
    const save = [...document.querySelectorAll("button")].find((button) =>
      button.textContent.includes("Salvar mudanças"),
    );
    assert.equal(save?.disabled, false);
  });

const box = (): HTMLElement => document.querySelector<HTMLElement>('[role="checkbox"]')!;

void it("says what the posted installments keep and offers the new tuition only to those that followed it", async () => {
  const own = { amountCents: 17_500, nominalCents: 17_500, openPrincipalCents: 17_500 };
  const rows = [installment(1), installment(4), installment(5), installment(6, own)];
  const schedule = { ...EMPTY_SCHEDULE, orderId: id(9), dueDay: 10, rows };
  const asked: { operations: { type: string }[] }[] = [];
  const saved: Wire[] = [];
  unmount = await mount(<CachedEditor />, (path, input) => {
    if (path === "finance.contractTerms") return { data: terms };
    if (path === "finance.contractRestructureSchedule") return { data: schedule };
    if (path === "finance.confirmContractRestructure") {
      saved.push(input);
      return { data: {} };
    }
    if (path !== "finance.previewContractRestructure") return { refused: `Unexpected ${path}` };
    asked.push(input as (typeof asked)[number]);
    return {
      data: {
        contractId: CONTRACT,
        version: `v${asked.length}`,
        startsOn: null,
        endsOn: "2026-12-31",
        resultingEndsOn: "2026-12-31",
        resultingDurationMonths: 12,
        shift: null,
        orders: [],
        terms: { before: terms, after: { ...terms, monthlyAmountCents: 18_000 } },
        warnings: [],
      },
    };
  });
  await waitFor("the contract loads", () => page().includes("Condições"));
  await settle(() => press("Condições"));
  await waitFor("the terms", () => document.querySelector("#baseMonthlyAmountCents") !== null);
  await settle(() => type("#baseMonthlyAmountCents", "180,00"));
  await settle(() => press("Revisar mudanças"));
  await waitFor("the review", () => page().includes("Parcelas em aberto"));
  assert.match(page(), /que continuam como estão: 3 de R\$ 200,00 e 1 de R\$ 175,00\./);
  assert.match(page(), /Aplicar R\$ 180,00 às 2 próximas de R\$ 200,00/);
  assert.equal(box().getAttribute("aria-checked"), "false");
  assert.deepEqual(
    asked[0]!.operations.map((row) => row.type),
    ["SET_TERMS"],
  );
  await settle(() => box().click());
  await waitFor("the second preview", () => box().getAttribute("aria-checked") === "true");
  assert.deepEqual(asked[1]!.operations.slice(0, -1), [
    { type: "MOVE", installmentId: id(4), amountCents: 18_000 },
    { type: "MOVE", installmentId: id(5), amountCents: 18_000 },
  ]);
  assert.match(page(), /que continuam como estão: 1 de R\$ 200,00 e 1 de/);
  assert.match(page(), /R\$ 775,00 → R\$ 735,00/);
  await settle(() => press("Salvar mudanças"));
  await waitFor("the save", () => saved.length === 1);
  const sent = saved[0] as { version: string; operations: object[] };
  assert.deepEqual([sent.version, sent.operations], ["v2", asked[1]!.operations]);
});

void it("a full scholarship cancels the upcoming installments, unless staff keep them", async () => {
  const own = { amountCents: 17_500, nominalCents: 17_500, openPrincipalCents: 17_500 };
  const part = { openPrincipalCents: 12_000, paidCents: 8_000, kept: "PAID" };
  const rows = [
    installment(1),
    installment(3, part),
    installment(4),
    installment(5),
    installment(6, own),
    installment(7, { kept: "NEGOTIATED" }),
  ];
  const schedule = { ...EMPTY_SCHEDULE, orderId: id(9), dueDay: 10, rows };
  const asked: { operations: { type: string }[] }[] = [];
  unmount = await mount(<CachedEditor />, (path, input) => {
    if (path === "finance.contractTerms") return { data: terms };
    if (path === "finance.contractRestructureSchedule") return { data: schedule };
    if (path !== "finance.previewContractRestructure") return { refused: `Unexpected ${path}` };
    asked.push(input as (typeof asked)[number]);
    return {
      data: {
        contractId: CONTRACT,
        version: `v${asked.length}`,
        startsOn: null,
        endsOn: "2026-12-31",
        resultingEndsOn: "2026-12-31",
        resultingDurationMonths: 12,
        shift: null,
        orders: [],
        terms: { before: terms, after: { ...terms, scholarshipPct: 100, monthlyAmountCents: 0 } },
        warnings: [],
      },
    };
  });
  await waitFor("the contract loads", () => page().includes("Condições"));
  await settle(() => press("Condições"));
  await waitFor("the terms", () => document.querySelector("#scholarshipPct") !== null);
  await settle(() => type("#scholarshipPct", "200,00"));
  await settle(() => press("Revisar mudanças"));
  await waitFor("the review", () => page().includes("Cancelar as 2 próximas de R$ 200,00"));
  assert.equal(box().getAttribute("aria-checked"), "true");
  assert.deepEqual(
    asked.map(({ operations }) => operations.map((row) => row.type)),
    [["REMOVE", "REMOVE", "SET_TERMS"]],
  );
  assert.match(
    page(),
    /10\/01\/2026, R\$ 200,00 \(vencida\), 10\/03\/2026, R\$ 120,00 \(paga em parte\), 10\/06\/2026, R\$ 175,00 \(valor próprio\) e 10\/07\/2026, R\$ 200,00 \(negociada\)\./,
  );
  assert.match(page(), /R\$ 1\.095,00 → R\$ 695,00/);
  await settle(() => box().click());
  await waitFor("the other preview", () => box().getAttribute("aria-checked") === "false");
  assert.deepEqual(
    asked[1]!.operations.map((row) => row.type),
    ["SET_TERMS"],
  );
  assert.doesNotMatch(page(), /→ R\$ 695,00/);
});

/** What the server lists for installments of R$ 200,00, less a discount of each. */
const less = (
  value: number,
  { cents, ...patch }: { cents: number } & Partial<Record<string, string | number>>,
): object =>
  installment(value, {
    amountCents: 20_000 - cents,
    nominalCents: 20_000 - cents,
    openPrincipalCents: 20_000 - cents,
    ...patch,
  });

for (const fixed of [0, 1_000])
  for (const [name, after] of [
    ["full", 0],
    ["partial", 10_000],
  ] as const)
    void it(`a ${name} scholarship reaches the installments that follow a fixed discount of ${fixed}`, () => {
      const rows = [
        less(1, { cents: fixed }),
        less(2, {
          cents: fixed,
          openPrincipalCents: 12_000 - fixed,
          paidCents: 8_000,
          kept: "PAID",
        }),
        less(3, { cents: fixed }),
        less(4, { cents: fixed + 500 }),
        less(5, { cents: fixed, kept: "NEGOTIATED" }),
        less(6, { cents: fixed }),
        less(7, { cents: fixed, openPrincipalCents: 0, paidCents: 20_000 - fixed, kept: "PAID" }),
      ];
      const lines = startSchedule(rows as Parameters<typeof startSchedule>[0]);
      const change = agreedChange(
        { before: 20_000, after },
        { fixedDiscountCents: fixed, today: "2026-02-01" },
      );
      const result = new Map(withAgreedAmount(lines, change).map(({ key, cents }) => [key, cents]));
      const changed = lines.filter(({ key, cents }) => result.get(key) !== cents);
      assert.deepEqual(
        changed.map(({ key }) => key),
        [id(3), id(6)],
      );
      // Less the fixed discount once; a full scholarship leaves nothing to charge.
      const expected = after === 0 ? undefined : after - fixed;
      assert.deepEqual(
        changed.map(({ key }) => result.get(key)),
        [expected, expected],
      );
    });

void it("a fixed discount as large as what is left of the tuition leaves nothing to charge", () => {
  const lines = startSchedule([less(3, { cents: 1_000 })] as Parameters<typeof startSchedule>[0]);
  const today = "2026-02-01";
  const change = agreedChange({ before: 20_000, after: 800 }, { fixedDiscountCents: 1_000, today });
  assert.deepEqual(withAgreedAmount(lines, change), []);
});

for (const [scholarship, after, offer, operation] of [
  ["200,00", 0, "Cancelar as 2 próximas de R$ 190,00", { type: "REMOVE" }],
  ["100,00", 10_000, "Aplicar R$ 90,00 às 2 próximas de R$ 190,00", { type: "MOVE" }],
] as const)
  void it(`with a fixed discount the review offers: ${offer}`, async () => {
    const rows = [
      less(1, { cents: 1_000 }),
      less(4, { cents: 1_000 }),
      less(5, { cents: 1_000 }),
      less(6, { cents: 3_000 }),
    ];
    const schedule = {
      ...EMPTY_SCHEDULE,
      orderId: id(9),
      dueDay: 10,
      fixedDiscountCents: 1_000,
      rows,
    };
    const asked: { operations: { type: string; amountCents?: number }[] }[] = [];
    unmount = await mount(<CachedEditor />, (path, input) => {
      if (path === "finance.contractTerms") return { data: terms };
      if (path === "finance.contractRestructureSchedule") return { data: schedule };
      if (path !== "finance.previewContractRestructure") return { refused: `Unexpected ${path}` };
      asked.push(input as (typeof asked)[number]);
      return {
        data: {
          contractId: CONTRACT,
          version: `v${asked.length}`,
          startsOn: null,
          endsOn: "2026-12-31",
          resultingEndsOn: "2026-12-31",
          resultingDurationMonths: 12,
          shift: null,
          orders: [],
          terms: { before: terms, after: { ...terms, monthlyAmountCents: after } },
          warnings: [],
        },
      };
    });
    await waitFor("the contract loads", () => page().includes("Condições"));
    await settle(() => press("Condições"));
    await waitFor("the terms", () => document.querySelector("#scholarshipPct") !== null);
    await settle(() => type("#scholarshipPct", scholarship));
    await settle(() => press("Revisar mudanças"));
    await waitFor("the offer", () => page().includes(offer));
    const free = after === 0;
    assert.equal(box().getAttribute("aria-checked"), String(free));
    assert.equal(
      page().includes(
        "Com o desconto fixo de R$ 10,00, a mensalidade de R$ 100,00 fica em R$ 90,00.",
      ),
      !free,
    );
    if (free) assert.match(page(), /10\/06\/2026, R\$ 170,00 \(valor próprio\)/);
    await settle(() => box().click());
    await waitFor("the other preview", () => asked.length === 2);
    const applied = asked[free ? 0 : 1]!.operations.slice(0, -1);
    assert.deepEqual(applied, [
      { ...operation, installmentId: id(4), ...(!free && { amountCents: 9_000 }) },
      { ...operation, installmentId: id(5), ...(!free && { amountCents: 9_000 }) },
    ]);
    assert.deepEqual(
      asked[free ? 1 : 0]!.operations.map((row) => row.type),
      ["SET_TERMS"],
    );
  });

void it("names every installment whose number follows a move", async () => {
  unmount = await mount(
    <RestructureReview
      preview={{
        contractId: CONTRACT,
        version: "v1",
        startsOn: null,
        endsOn: null,
        resultingEndsOn: null,
        resultingDurationMonths: 12,
        changes: "",
        terms: { before: terms, after: terms },
        termsReach: null,
        warnings: [
          {
            code: "CHARGES_CHANGED",
            beforeCents: 669,
            afterCents: 300,
            sequenceNumber: 3,
            dueDate: "2026-02-20",
          },
        ],
        shift: {
          fromSequenceNumber: 5,
          movedCount: 2,
          months: 1,
          dueDay: null,
          lastDueDate: "2026-07-10",
          kept: [{ sequenceNumber: 6, dueDate: "2026-06-10", reason: "PAID" as const }],
        },
        orders: [
          {
            orderId: id(9),
            kind: "TUITION",
            materialName: null,
            beforeCents: 150_000,
            afterCents: 150_000,
            removed: [],
            added: [],
            moved: [
              {
                installmentId: id(5),
                sequenceNumber: 5,
                resultingSequenceNumber: 3,
                dueDate: "2026-05-10",
                resultingDueDate: "2026-02-20",
                amountCents: 50_000,
                resultingAmountCents: 50_000,
                nominalChangeCents: 0,
                chargesCents: 669,
                resultingChargesCents: 300,
                paidCents: 0,
                waived: false,
                postedInterest: null,
              },
            ],
            renumbered: [
              { installmentId: id(5), from: 5, to: 3 },
              { installmentId: id(3), from: 3, to: 4 },
              { installmentId: id(4), from: 4, to: 5 },
            ],
          },
        ],
      }}
    />,
    () => ({ data: null }),
  );
  assert.match(page(), /Ficam onde estão: 6 \(com pagamento\)/);
  assert.match(page(), /ordem dos vencimentos: 3 → 4, 4 → 5/);
  assert.match(page(), /encargos passam de R\$ 6,69 para R\$ 3,00/);
});

void it("says what a new last day does and which book a notice is about", async () => {
  unmount = await mount(
    <RestructureWarnings
      warnings={[
        {
          code: "TERM_SHORTENED",
          endsOn: "2026-12-31",
          resultingEndsOn: "2026-06-30",
          laterInstallments: 2,
        },
        {
          code: "RENEWAL_OVERLAP",
          renewalStartsOn: "2026-07-01",
          resultingEndsOn: "2026-08-31",
        },
        {
          code: "OUTSIDE_TERM",
          materialName: "Livro 1",
          sequenceNumber: 2,
          dueDate: "2027-01-10",
        },
      ]}
    />,
    () => ({ data: null }),
  );
  assert.match(page(), /terminar em 30\/06\/2026, antes de 31\/12\/2026/);
  assert.match(page(), /continuam sendo cobradas: 2\./);
  assert.match(page(), /renovação começa em 01\/07\/2026\. Até 31\/08\/2026/);
  assert.match(page(), /Livro 1\. Parcela 2: 10\/01\/2027 fica fora/);
});

void it("reviews a contract whose fixed discount takes the whole tuition, and names a missing amount", async () => {
  const free = { openPrincipalCents: 0, nominalCents: 0 };
  const schedule = {
    ...EMPTY_SCHEDULE,
    orderId: id(9),
    dueDay: 10,
    fixedDiscountCents: 20_000,
    rows: [installment(4, free), installment(5, free)],
  };
  const asked: Wire[] = [];
  unmount = await mount(<CachedEditor />, (path, input) => {
    if (path === "finance.contractTerms") return { data: terms };
    if (path === "finance.contractRestructureSchedule") return { data: schedule };
    if (path === "finance.previewContractRestructure") asked.push(input);
    return { refused: "Prévia pedida." };
  });
  await waitFor("the contract loads", () => page().includes("Condições"));
  await settle(() => press("Condições"));
  await waitFor("the terms", () => document.querySelector("#fixedLateFeeCents") !== null);
  await settle(() => type("#fixedLateFeeCents", "10,00"));
  await settle(() => press("Revisar mudanças"));
  await waitFor("the preview", () => asked.length === 1);
  await settle(() => press("Parcelas"));
  assert.doesNotMatch(page(), /Informe o valor da parcela/u);
  await settle(() => press("Adicionar parcela"));
  await settle(() => press("Revisar mudanças"));
  assert.match(page(), /Informe o valor da parcela/u);
  assert.equal(asked.length, 1);
});
