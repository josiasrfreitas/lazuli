import assert from "node:assert/strict";
import { after, afterEach, it } from "node:test";
import type { ReactElement } from "react";
import { NuqsTestingAdapter } from "nuqs/adapters/testing";
import { mount, press, settle, type, waitFor, type Wire } from "../support/trpc-dom.js";
import { PAYMENT_PREVIEW, PAYMENT_ROW } from "../support/payment-draft.js";

// The table and the page need two browser features the shared DOM does not offer.
globalThis.Element.prototype.getAnimations = () => [];
Object.assign(globalThis, {
  addEventListener: globalThis.window.addEventListener.bind(globalThis.window),
  removeEventListener: globalThis.window.removeEventListener.bind(globalThis.window),
});

// Loaded after the DOM exists: the dialogs never mount when imported before it.
const { toastManager } = await import("@lazuli/ui");
const { AppRouterContext } =
  await import("next/dist/shared/lib/app-router-context.shared-runtime.js");
const { InstallmentsPage } = await import("../../src/features/installments/installments-page.js");
const { useAnnouncePayment } = await import("../../src/features/installments/announce-payment.js");
const { trpc } = await import("../../src/lib/trpc.js");

const router = {
  back: () => {},
  forward: () => {},
  refresh: () => {},
  push: () => {},
  replace: () => {},
  prefetch: () => {},
};

type Toast = Parameters<typeof toastManager.add>[0];
type Shown = Pick<Toast, "title" | "description"> & { stillListed: boolean };
const toasts: Shown[] = [];
// Of nobody's page, so it is received in the payment dialog.
const CHARGE = { ...PAYMENT_ROW, beneficiaries: [] };
const CONFIRMATION = `Pagamento registrado: ${PAYMENT_ROW.payer.name}, R$\u00A0230,00.`;
const ROW_ACTION = "Receber:";
const rowListed = (): boolean => Boolean(document.querySelector(`[aria-label^="${ROW_ACTION}"]`));
const add = toastManager.add;
toastManager.add = (({ title, description }: Toast) => {
  toasts.push({ title, description, stillListed: rowListed() });
  return "toast";
}) as typeof add;
after(() => {
  toastManager.add = add;
});

let unmount: (() => Promise<void>) | undefined;
afterEach(async () => {
  await unmount?.();
  unmount = undefined;
  toasts.length = 0;
});

const listing = (rows: object[]): Wire => ({
  view: "all",
  rows,
  page: 1,
  pageCount: 1,
  total: rows.length,
});

async function mountPage(answers: Record<string, (input: Wire) => Wire>): Promise<void> {
  unmount = await mount(
    <AppRouterContext.Provider value={router}>
      <NuqsTestingAdapter hasMemory>
        <InstallmentsPage />
      </NuqsTestingAdapter>
    </AppRouterContext.Provider>,
    (path, input) => ({ data: answers[path]?.(input) ?? null }),
  );
  await waitFor("the charge", rowListed);
}

/** The page with one open charge; `beforeConfirm` runs as the payment is sent. */
async function payOnPage(beforeConfirm: () => void = () => {}): Promise<void> {
  let paid = false;
  await mountPage({
    "finance.installments": () => listing(paid ? [] : [CHARGE]),
    "finance.paymentMethods": () => [
      { id: "pix", code: "PIX", name: "Pix", allowsExternalInstallments: false },
    ],
    "finance.previewPayments": () => PAYMENT_PREVIEW,
    "finance.confirmPayments": () => {
      paid = true;
      beforeConfirm();
      return [];
    },
  });
  await settle(() => press(ROW_ACTION));
  await waitFor("the preview", () =>
    Boolean(document.querySelector('button[type="submit"]:not(:disabled)')),
  );
  await settle(() =>
    document.querySelector<HTMLFormElement>("#register-payments")?.requestSubmit(),
  );
}

type Held = { fail: () => void; answer: () => void };

/** From here on, each read of the list waits until the test answers or fails it. */
function holdList(): Held[] {
  const held: Held[] = [];
  const fetchNow = globalThis.fetch;
  globalThis.fetch = (target, init) => {
    const url = String(target instanceof Request ? target.url : target);
    if (!url.includes("finance.installments")) return fetchNow(target, init);
    return new Promise((resolve, reject) => {
      held.push({
        fail: () => reject(new TypeError("offline")),
        answer: () => void fetchNow(target, init).then(resolve, reject),
      });
    });
  };
  return held;
}

const pastTheWait = async (): Promise<void> => {
  await new Promise((resolve) => setTimeout(resolve, 1600));
  await settle();
};

/** Pays on the page with the list held, and puts the shared `fetch` back afterwards. */
async function payWithListHeld(check: (held: Held[]) => Promise<void>): Promise<void> {
  const answered = globalThis.fetch;
  try {
    let held: Held[] = [];
    await payOnPage(() => {
      held = holdList();
    });
    await settle();
    await check(held);
  } finally {
    globalThis.fetch = answered;
    globalThis.window.history.replaceState(null, "", "/");
  }
}

void it("confirms a payment only once the page's list shows it", async () => {
  await payOnPage();
  await waitFor("the confirmation", () => toasts.length > 0);
  assert.deepEqual(toasts, [{ title: CONFIRMATION, description: undefined, stillListed: false }]);
});

const STILL_UPDATING = "As cobranças ainda estão sendo atualizadas.";
const NOT_UPDATED = "Não foi possível atualizar as cobranças. Recarregue a página.";
const shown = (): Shown["title"][][] =>
  toasts.map(({ title, description }) => [title, description]);

void it("confirms a saved payment even when the list never comes back", async () => {
  await payWithListHeld(async () => {
    assert.equal(toasts.length, 0);
    await pastTheWait();
    assert.deepEqual(shown(), [[CONFIRMATION, STILL_UPDATING]]);
  });
});

void it("names a refresh that failed in the confirmation itself", async () => {
  await payWithListHeld(async (held) => {
    await settle(() => held.at(-1)?.fail());
    await settle();
    assert.deepEqual(shown(), [[CONFIRMATION, NOT_UPDATED]]);
  });
});

void it("speaks only of the refresh when it fails after the confirmation", async () => {
  await payWithListHeld(async (held) => {
    await pastTheWait();
    await settle(() => held.at(-1)?.fail());
    await settle();
    assert.deepEqual(shown(), [
      [CONFIRMATION, STILL_UPDATING],
      [NOT_UPDATED, undefined],
    ]);
  });
});

void it("says nothing about a failed refresh after the user left the page", async () => {
  await payWithListHeld(async (held) => {
    await pastTheWait();
    globalThis.window.history.pushState(null, "", "/alunos");
    await settle(() => held.at(-1)?.fail());
    await settle();
    assert.deepEqual(shown(), [[CONFIRMATION, STILL_UPDATING]]);
  });
});

// What the payment dialog does: restart every finance read, then announce.
let pay = (): void => {};
function Payments(): ReactElement {
  const utils = trpc.useUtils();
  const announce = useAnnouncePayment();
  trpc.finance.installments.useQuery({ view: "all", page: 1, pageSize: 25 });
  pay = () => {
    void utils.finance.invalidate();
    void announce({ names: [PAYMENT_ROW.payer.name], amountCents: 23_000 });
  };
  return <span />;
}

void it("does not take a second payment's restart of the list for a failure", async () => {
  unmount = await mount(<Payments />, () => ({ data: listing([]) }));
  const answered = globalThis.fetch;
  try {
    const held = holdList();
    await settle(() => pay());
    await settle(() => pay());
    assert.equal(toasts.length, 0);
    await settle(() => held.at(-1)?.answer());
    await settle();
    assert.deepEqual(shown(), [
      [CONFIRMATION, undefined],
      [CONFIRMATION, undefined],
    ]);
  } finally {
    globalThis.fetch = answered;
  }
});

const viewport = (): HTMLElement =>
  document.querySelector<HTMLElement>('[data-slot="table-viewport"]')!;

void it("starts unscrolled again after another search", async () => {
  await mountPage({ "finance.installments": () => listing([PAYMENT_ROW]) });
  viewport().scrollLeft = 400;
  await settle(() => type('input[type="search"]', "Ana"));
  await new Promise((resolve) => setTimeout(resolve, 700));
  await settle();
  assert.equal(viewport().scrollLeft, 0);
});

const OVER_LIMIT = "Receba até 100 parcelas por vez.";
const toolbar = (): HTMLElement | null =>
  document.querySelector<HTMLElement>('[data-slot="floating-toolbar"]');
const receiveSelected = (): HTMLButtonElement | undefined =>
  [...(toolbar()?.querySelectorAll("button") ?? [])].find((item) => item.textContent === "Receber");

void it("receives up to 100 charges picked across pages and explains the 101st", async () => {
  const charges = Array.from({ length: 101 }, (_, index) => ({
    ...CHARGE,
    installmentId: `15300000-0000-4000-8000-${String(index).padStart(12, "0")}`,
    sequenceNumber: index + 1,
    scheduleTotal: 101,
  }));
  const PER_PAGE = 51;
  await mountPage({
    "finance.installments": (input) => {
      const { page } = input as { page: number };
      const rows = charges.slice((page - 1) * PER_PAGE, page * PER_PAGE);
      return { view: "all", rows, page, pageCount: 2, total: charges.length };
    },
  });
  const tick = (label: string): Promise<void> =>
    settle(() => document.querySelector<HTMLElement>(`[aria-label="${label}"]`)?.click());
  await tick("Selecionar recebíveis visíveis");
  assert.match(toolbar()?.textContent ?? "", /^51 selecionados/);
  await settle(() => press("Próxima"));
  await waitFor(
    "the second page",
    () => toolbar()?.textContent?.includes("51 fora da vista") === true,
  );
  await tick("Selecionar recebíveis visíveis");
  // Nothing is left out of the selection to fit.
  assert.match(toolbar()?.textContent ?? "", /^101 selecionados/);
  assert.match(toolbar()?.textContent ?? "", new RegExp(OVER_LIMIT, "u"));
  assert.equal(receiveSelected()?.disabled, true);

  const [last] = charges.slice(-1);
  await tick(`Selecionar ${last?.payer.name}, parcela 101, vencimento ${last?.dueDate}`);
  assert.match(toolbar()?.textContent ?? "", /^100 selecionados/);
  assert.equal(toolbar()?.textContent?.includes(OVER_LIMIT), false);
  assert.equal(receiveSelected()?.disabled, false);
});
