import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import type { PaymentOperationInput } from "@lazuli/validators";
import {
  mount,
  press,
  settle,
  type,
  waitFor,
  type Answer,
  type Wire,
} from "../support/trpc-dom.js";
import { PAYMENT_PREVIEW, PAYMENT_ROW } from "../support/payment-draft.js";

const { PaymentDialog } = await import("../../src/features/installments/payment/payment-dialog.js");
const { TreatmentDialog } =
  await import("../../src/features/financial-treatments/treatment-dialog.js");

let unmount: (() => Promise<void>) | undefined;
afterEach(async () => {
  await unmount?.();
  unmount = undefined;
});

const OTHER_ID = "15300000-0000-4000-8000-000000000009";
const ROWS = [PAYMENT_ROW, { ...PAYMENT_ROW, installmentId: OTHER_ID, sequenceNumber: 2 }];
const METHODS = [
  { id: "pix", code: "PIX", name: "Pix", allowsExternalInstallments: false },
  { id: "credit", code: "CREDIT", name: "Crédito", allowsExternalInstallments: true },
];

const BOOK_ID = "15300000-0000-4000-8000-000000000019";
type Preview = { items: { installmentId: string }[] };
const quotes = ({ items }: Preview): Wire =>
  items.map(({ installmentId }) => ({
    ...PAYMENT_PREVIEW[0],
    installmentId,
    // The second charge is a book, agreed at 10% in 6 times; Settings say 11.5% for 3.
    ...(installmentId === BOOK_ID && {
      cardFee: { agreed: { pct: 10, times: 6 }, configured: { "3": 11.5 } },
    }),
    line: { ...PAYMENT_PREVIEW[0]?.line, installmentId },
  }));

async function openPayment(rows = ROWS, quote = quotes): Promise<PaymentOperationInput[]> {
  const sent: PaymentOperationInput[] = [];
  const answers: Record<string, (input: Wire) => Wire> = {
    "finance.paymentMethods": () => METHODS,
    "finance.previewPayments": (input) => quote(input as Preview),
    "finance.installments": () => ({ view: "all", rows: [], page: 1, pageCount: 1 }),
    "finance.confirmPayments": (input) => {
      sent.push(input as PaymentOperationInput);
      return [];
    },
  };
  unmount = await mount(
    <PaymentDialog open rows={rows} onOpenChange={() => {}} onRegistered={() => {}} />,
    (path, input) => ({ data: answers[path]?.(input) ?? null }),
  );
  return sent;
}
/** Enabled again: the preview of the new list has arrived. */
const quoted = (): Promise<void> =>
  waitFor("the new preview", () =>
    Boolean(document.querySelector('button[type="submit"]:not(:disabled)')),
  );
const submitForm = (id: string): void =>
  document.querySelector<HTMLFormElement>(`#${id}`)?.requestSubmit();
const charges = (command: PaymentOperationInput | undefined): string[][] =>
  (command?.receipts ?? []).map((receipt) => receipt.allocations.map((line) => line.installmentId));

void it("never registers a charge that was just taken off the list", async () => {
  const sent = await openPayment();
  await settle(() => press("Detalhes de Mensalidade 2/12"));
  // The answer to the new preview arrives well before the row finishes leaving.
  await settle(() => press("Tirar da lista"));
  assert.match(document.body.textContent ?? "", /Registrar R\$\u00A0230,00/);
  await quoted();
  await settle(() => submitForm("register-payments"));
  assert.deepEqual(charges(sent[0]), [[PAYMENT_ROW.installmentId]]);
});

void it("registers a charge just marked as paid separately in its own receipt", async () => {
  const sent = await openPayment();
  await settle(() => press("Detalhes de Mensalidade 2/12"));
  await settle(() => press("Foi pago separado"));
  await quoted();
  await settle(() => submitForm("register-payments"));
  assert.deepEqual(charges(sent[0]), [[PAYMENT_ROW.installmentId], [OTHER_ID]]);
});

void it("lets a single charge chosen by mistake be taken off", async () => {
  await openPayment([PAYMENT_ROW]);
  await settle(() => press("Tirar da lista"));
  assert.equal(document.querySelector('input[name^="received-"]'), null);
  assert.ok(document.querySelector('input[name="search"]'));
});

const ANA = "15300000-0000-4000-8000-00000000000a";
const BRUNO = "15300000-0000-4000-8000-00000000000b";
type Row = {
  id: string;
  scheduleTotal: number;
  origin: string;
  material: null;
  dueDate: string;
  balanceCents: number;
  chargesCents: number;
  agreedLateFeeCents: number;
  sequenceNumber: number;
  party: { key: string; name: string };
};
const row = (id: string, name: string): Row => ({
  id,
  sequenceNumber: 4,
  scheduleTotal: 12,
  origin: "TUITION",
  material: null,
  dueDate: "2026-08-15",
  balanceCents: 26_933,
  chargesCents: 1933,
  agreedLateFeeCents: 0,
  party: { key: `student-${name}`, name },
});

async function openTreatment(
  ids: string[],
  server: { rows: Row[]; preview: () => ReturnType<Answer> },
): Promise<void> {
  unmount = await mount(<TreatmentDialog initialIds={ids} onClose={() => {}} />, (path) =>
    path === "finance.previewTreatment" ? server.preview() : { data: { rows: server.rows } },
  );
}
const alerts = (): string =>
  [...document.querySelectorAll('[role="alert"]')].map((item) => item.textContent).join(" ");

void it("keeps every student's name on screen when nobody is ticked", async () => {
  const rows = [row(ANA, "Ana Lima"), row(BRUNO, "Bruno Reis")];
  await openTreatment([ANA, BRUNO], { rows, preview: () => ({ data: null }) });
  for (const id of [ANA, BRUNO])
    await settle(() => document.querySelector<HTMLElement>(`#treatment-parcel-${id}`)?.click());
  const names = [...document.querySelectorAll('li [title="Ana Lima"], li [title="Bruno Reis"]')];
  assert.deepEqual(
    names.map((name) => name.className === "sr-only"),
    [false, false],
  );
});

void it("shows the new balance and what changed when the agreement is refused", async () => {
  const server = {
    rows: [row(ANA, "Ana Lima")],
    preview: (): ReturnType<Answer> => {
      server.rows = [{ ...row(ANA, "Ana Lima"), balanceCents: 25_933, chargesCents: 933 }];
      return { refused: "O desconto passa dos encargos da parcela." };
    },
  };
  await openTreatment([ANA], server);
  await settle(() =>
    document.querySelector<HTMLElement>('input[name="charges-mode"][value="forgive"]')?.click(),
  );
  await settle(() => type("#treatment-reason", "Combinado com o responsável"));
  await settle(() => submitForm("financial-treatment"));
  await waitFor("the refusal", () => alerts().includes("passou de"));
  assert.match(alerts(), /Mensalidade 4\/12.*R\$\u00A0269,33.*R\$\u00A0259,33/);
  assert.match(document.querySelector("li s")?.textContent ?? "", /259,33/);
});

type Page = { studentId?: string; installmentIds?: string[]; cursor?: number };
const PAGE = 50;
/** Overdue charges by student, 50 at a time, as the server lists them. */
async function openBatch(
  students: Row[][],
  server: { page?: (input: Page) => ReturnType<Answer> | undefined; preview?: Answer } = {},
): Promise<void> {
  const ids = students.map(([first]) => first!.id);
  unmount = await mount(<TreatmentDialog initialIds={ids} onClose={() => {}} />, (path, input) => {
    if (path === "finance.previewTreatment") return server.preview?.(path, input) ?? { data: null };
    const wanted = input as Page;
    const { studentId, installmentIds, cursor } = wanted;
    const all = students.flat();
    const special = server.page?.(wanted);
    if (special) return special;
    if (installmentIds)
      return {
        data: { rows: all.filter(({ id }) => installmentIds.includes(id)), nextCursor: null },
      };
    const own = all.filter(({ party }) => party.key === studentId);
    const from = ((cursor ?? 1) - 1) * PAGE;
    const nextCursor = own.length > from + PAGE ? (cursor ?? 1) + 1 : null;
    return { data: { rows: own.slice(from, from + PAGE), nextCursor } };
  });
}
const chargeId = (name: string, number: number): string =>
  `15300000-0000-4000-${name.startsWith("Ana") ? "a" : "b"}000-${String(number).padStart(12, "0")}`;
const overdue = (name: string, length: number): Row[] =>
  Array.from({ length }, (_row, index) => ({
    ...row(chargeId(name, index + 1), name),
    sequenceNumber: index + 1,
    scheduleTotal: length,
  }));
const listed = (): string[] =>
  [...document.querySelectorAll<HTMLLabelElement>('label[for^="treatment-parcel-"]')].map((item) =>
    item.htmlFor.replace("treatment-parcel-", ""),
  );
const has = (words: string): boolean => (document.body.textContent ?? "").includes(words);
const LOAD_MORE = "Carregar mais";

void it("goes on past the first 50 overdue charges of each student of a batch", async () => {
  await openBatch([overdue("Ana Lima", 101), overdue("Bruno Reis", 51)]);
  assert.equal(listed().length, 2);
  await settle(() => press("Incluir outras"));
  await waitFor("the first pages", () => listed().length === 100);
  await settle(() => press(LOAD_MORE));
  await waitFor("the second pages", () => listed().length === 151);
  assert.equal(listed().filter((id) => id === chargeId("Bruno Reis", 51)).length, 1);
  await settle(() => press(LOAD_MORE));
  await waitFor("the last page", () => listed().includes(chargeId("Ana Lima", 101)));
  assert.equal(new Set(listed()).size, 152);
  assert.equal(listed().length, 152);
  assert.equal(has(LOAD_MORE), false);
});

void it("says when more charges could not be read and reads them again", async () => {
  let down = true;
  await openBatch([overdue("Ana Lima", 51), overdue("Bruno Reis", 2)], {
    page: ({ cursor }) => (cursor === 2 && down ? { refused: "fora do ar" } : undefined),
  });
  await settle(() => press("Incluir outras"));
  await settle(() => press(LOAD_MORE));
  await waitFor("the failure", () => alerts().includes("Não foi possível carregar"));
  assert.equal(listed().length, 52);
  // Closing the list is not a way around the failure, nor does it stop the new attempt.
  await settle(() => press("Só as escolhidas"));
  down = false;
  await settle(() => press("Tentar novamente"));
  await waitFor("the answer", () => alerts() === "");
  await settle(() => press("Incluir outras"));
  await waitFor("the last charge", () => listed().includes(chargeId("Ana Lima", 51)));
  assert.equal(alerts(), "");
  assert.equal(listed().length, 53);
});

void it("keeps and refreshes a charge of a later page after the list is closed", async () => {
  const ana = overdue("Ana Lima", 51);
  const last = chargeId("Ana Lima", 51);
  await openBatch([ana], {
    preview: () => {
      ana[50] = { ...ana[50]!, balanceCents: 25_933, chargesCents: 933 };
      return { refused: "O desconto passa dos encargos da parcela." };
    },
  });
  await settle(() => press("Incluir outras"));
  await settle(() => press(LOAD_MORE));
  await waitFor("the last charge", () => listed().includes(chargeId("Ana Lima", 51)));
  await settle(() => document.querySelector<HTMLElement>(`#treatment-parcel-${last}`)?.click());
  await settle(() => press("Só as escolhidas"));
  assert.deepEqual(listed(), [chargeId("Ana Lima", 1), last]);
  await settle(() =>
    document.querySelector<HTMLElement>('input[name="charges-mode"][value="forgive"]')?.click(),
  );
  await settle(() => type("#treatment-reason", "Combinado com o responsável"));
  await settle(() => submitForm("financial-treatment"));
  await waitFor("the new balance", () => alerts().includes("passou de"));
  assert.match(alerts(), /Mensalidade 51\/51.*R\$\u00A0269,33.*R\$\u00A0259,33/);
});

void it("charges the fee on the book only and sends what is on screen", async () => {
  const book = { ...PAYMENT_ROW, installmentId: BOOK_ID, origin: "MATERIAL" as const };
  const sent = await openPayment([PAYMENT_ROW, book]);
  await settle(() => press("Crédito"));
  const receiptId = document.querySelector<HTMLInputElement>('[name^="card-fee-"]')?.name.slice(9);
  assert.ok(receiptId);
  // Paid at once, the agreed 10% for 6 times does not apply and Settings have no rate.
  assert.match(document.body.textContent ?? "", /combinada na matrícula, 10%, era para 6×/u);
  await quoted();
  await settle(() => submitForm("register-payments"));
  assert.equal(sent.length, 0);
  assert.match(alerts(), /Informe a taxa do cartão/u);
  await settle(() => type(`[name="card-fee-${receiptId}"]`, "10"));
  await settle(() => submitForm("register-payments"));
  // 230,00 of tuition stay out; 230,00 of books take 10% of 255,56.
  assert.deepEqual(sent[0]?.receipts[0]?.cardFee, { pct: 10, bearer: "STUDENT", feeCents: 2556 });
  assert.equal(sent[0]?.receipts[0]?.amountCents, 46_000);
});

void it("leaves the planned card fee out of a book paid in another method", async () => {
  const book = { ...PAYMENT_ROW, installmentId: BOOK_ID, origin: "MATERIAL" as const };
  const materialReceipt = {
    name: "Essentials 1",
    chargedCents: 25_556,
    feeCents: 2556,
    netCents: 23_000,
    plannedMethod: "CREDIT",
    plannedExternalInstallments: 6,
  };
  const line = { ...PAYMENT_PREVIEW[0]?.line, installmentId: BOOK_ID, materialReceipt };
  const sent = await openPayment([book], () => [
    { ...PAYMENT_PREVIEW[0], installmentId: BOOK_ID, line, cardFee: null },
  ]);
  await quoted();
  await settle(() => press("Pix"));
  await quoted();
  for (const toggle of document.querySelectorAll<HTMLButtonElement>('[aria-expanded="false"]'))
    await settle(() => toggle.click());
  const text = document.body.textContent ?? "";
  assert.doesNotMatch(text, /Venda|Taxa do cartão|255,56/u);
  await settle(() => submitForm("register-payments"));
  assert.equal(sent[0]?.receipts[0]?.cardFee, undefined);
  assert.equal(sent[0]?.receipts[0]?.amountCents, 23_000);
});

const AGREEMENT = {
  id: "15300000-0000-4000-8000-0000000000aa",
  reason: "Prazo combinado",
  actorName: "Secretaria",
  reductionCents: 500,
  sequenceNumber: 1,
  origin: "TUITION",
  effectiveDate: "2026-10-10",
  previousDueDate: "2026-09-30",
  newDueDate: "2026-10-20",
  blocker: null as string | null,
  receiptsToCancel: [],
};
type Undo = { agreementId: string; reason: string };
async function openBeforeAgreement(server: {
  blocker?: string;
  undo?: () => ReturnType<Answer>;
}): Promise<{ undone: Undo[]; paid: Wire[] }> {
  const undone: Undo[] = [];
  const paid: Wire[] = [];
  const later = { through: "2026-10-10", balanceCents: 0 };
  const [preview] = PAYMENT_PREVIEW;
  const line = { ...preview?.line, later };
  const beforeAgreement = { ...preview, agreementDate: "2026-10-10", line };
  const moved = { ...PAYMENT_ROW, dueDate: "2026-10-20" };
  unmount = await mount(
    <PaymentDialog open rows={[moved]} onOpenChange={() => {}} onRegistered={() => {}} />,
    (path, input) => {
      if (path === "finance.paymentMethods") return { data: METHODS };
      if (path === "finance.previewPayments")
        return { data: [undone.length > 0 ? preview : beforeAgreement] };
      if (path === "finance.treatmentUndoOptions")
        return { data: { ...AGREEMENT, blocker: server.blocker ?? null } };
      if (path === "finance.undoTreatment") {
        const refusal = server.undo?.();
        if (refusal) return refusal;
        undone.push(input as Undo);
        return { data: { installmentId: PAYMENT_ROW.installmentId, undone: true } };
      }
      if (path === "finance.confirmPayments") paid.push(input);
      return { data: null };
    },
  );
  return { undone, paid };
}

void it("undoes a later negotiation from the payment without registering the payment", async () => {
  const { undone, paid } = await openBeforeAgreement({});
  assert.match(document.body.textContent ?? "", /anterior à negociação de 10\/10\/2026/u);
  await settle(() => press("Desfazer a negociação de 10/10/2026"));
  await waitFor("the negotiation", () => Boolean(document.querySelector("#undo-treatment-reason")));
  assert.match(document.body.textContent ?? "", /volta de 20\/10\/2026 para 30\/09\/2026/u);

  await settle(() => submitForm("undo-treatment"));
  assert.match(document.body.textContent ?? "", /Informe por que a negociação será desfeita/u);
  assert.equal(undone.length, 0);

  await settle(() => type("#undo-treatment-reason", "Pagou antes do acordo"));
  await settle(() => submitForm("undo-treatment"));
  await waitFor("the dialog to close", () => !document.querySelector("#undo-treatment"));
  assert.deepEqual(undone, [{ agreementId: AGREEMENT.id, reason: "Pagou antes do acordo" }]);
  assert.equal(paid.length, 0);
  await waitFor(
    "the charge without it",
    () => !(document.body.textContent ?? "").includes("Desfazer a negociação"),
  );
  assert.match(document.body.textContent ?? "", /30\/09\/2026/u);
  assert.doesNotMatch(document.body.textContent ?? "", /Desfazer a negociação/u);
});

void it("explains the safe order when the negotiation cannot be undone yet", async () => {
  const { undone } = await openBeforeAgreement({ blocker: "Cancele esse recebimento primeiro." });
  await settle(() => press("Desfazer a negociação de 10/10/2026"));
  await waitFor("the reason", () => alerts().includes("Cancele esse recebimento primeiro."));
  assert.equal(document.querySelector("#undo-treatment-reason"), null);
  const submit = document.querySelector<HTMLButtonElement>("#undo-treatment-submit");
  assert.equal(submit?.disabled, true);
  assert.equal(undone.length, 0);
});

void it("keeps the typed reason when undoing is refused", async () => {
  await openBeforeAgreement({ undo: () => ({ refused: "Já existe um recebimento posterior." }) });
  await settle(() => press("Desfazer a negociação de 10/10/2026"));
  await waitFor("the negotiation", () => Boolean(document.querySelector("#undo-treatment-reason")));
  await settle(() => type("#undo-treatment-reason", "Pagou antes"));
  await settle(() => submitForm("undo-treatment"));
  await waitFor("the refusal", () =>
    (document.body.textContent ?? "").includes("Já existe um recebimento posterior."),
  );
  assert.equal(
    document.querySelector<HTMLTextAreaElement>("#undo-treatment-reason")?.value,
    "Pagou antes",
  );
});
