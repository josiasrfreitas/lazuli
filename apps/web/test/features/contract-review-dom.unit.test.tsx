import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import { useQueryClient } from "@tanstack/react-query";
import type { ReactElement } from "react";
import { mount, press, settle, type, waitFor, type Answer } from "../support/trpc-dom.js";

// jsdom has no CSS.escape, which the dialog uses to focus its first field; these names need none.
Object.assign(globalThis, { CSS: { escape: (name: string) => name } });

const { ContractTermsDialog } =
  await import("../../src/features/students/profile/contract-terms-dialog.js");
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
};
const page = (): string => document.body.textContent.replaceAll("\u00A0", " ");

/** The app keeps answers for 30 seconds; the test client does not unless told to. */
function CachedTerms(): ReactElement {
  useQueryClient().setDefaultOptions({ queries: { retry: false, staleTime: 30_000 } });
  return <ContractTermsDialog contractId={CONTRACT} onClose={() => {}} />;
}

void it("shows a tuition below the minimum before confirming, from a fresh preview each time", async () => {
  let previews = 0;
  const answer: Answer = (path) => {
    if (path === "finance.contractTerms") return { data: terms };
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
  unmount = await mount(<CachedTerms />, answer);
  await waitFor("the terms load", () => document.querySelector("#baseMonthlyAmountCents") !== null);
  await settle(() => type("#baseMonthlyAmountCents", "100,00"));
  await settle(() => press("Revisar alterações"));
  await waitFor("the review", () => page().includes("Confira antes de confirmar"));
  assert.match(page(), /mensalidade de R\$ 100,00 fica abaixo do mínimo da escola, R\$ 160,00/);
  await settle(() => press("Voltar"));
  await waitFor("the form again", () => document.querySelector("#baseMonthlyAmountCents") !== null);
  await settle(() => press("Revisar alterações"));
  await waitFor("the second review", () => page().includes("Confira antes de confirmar"));
  assert.equal(previews, 2);
});

void it("names every installment whose number follows a move", async () => {
  unmount = await mount(
    <RestructureReview
      reason=""
      onReason={() => {}}
      preview={{
        contractId: CONTRACT,
        version: "v1",
        startsOn: null,
        endsOn: null,
        resultingEndsOn: null,
        resultingDurationMonths: 12,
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
          kept: [{ sequenceNumber: 6, dueDate: "2026-06-10", reason: "PAID" }],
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
  assert.match(page(), /2 parcelas mudam de data. Ficam onde estão: 6 \(com pagamento\)/);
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
