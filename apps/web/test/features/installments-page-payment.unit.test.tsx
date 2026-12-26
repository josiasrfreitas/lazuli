import assert from "node:assert/strict";
import { after, afterEach, it } from "node:test";
import { NuqsTestingAdapter } from "nuqs/adapters/testing";
import { mount, press, settle, waitFor, type Wire } from "../support/trpc-dom.js";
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
const CONFIRMATION = "Pagamento registrado: Ana Maria Nome Longo, R$\u00A0230,00.";
const ROW_ACTION = "Registrar pagamento:";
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

/** The page with one open charge; `beforeConfirm` runs as the payment is sent. */
async function payOnPage(beforeConfirm: () => void = () => {}): Promise<void> {
  let paid = false;
  const answers: Record<string, () => Wire> = {
    "finance.installments": () => ({
      view: "all",
      rows: paid ? [] : [PAYMENT_ROW],
      page: 1,
      pageCount: 1,
      total: paid ? 0 : 1,
    }),
    "finance.paymentMethods": () => [
      { id: "pix", code: "PIX", name: "Pix", allowsExternalInstallments: false },
    ],
    "finance.previewPayments": () => PAYMENT_PREVIEW,
    "finance.confirmPayments": () => {
      paid = true;
      beforeConfirm();
      return [];
    },
  };
  unmount = await mount(
    <AppRouterContext.Provider value={router}>
      <NuqsTestingAdapter>
        <InstallmentsPage />
      </NuqsTestingAdapter>
    </AppRouterContext.Provider>,
    (path) => ({ data: answers[path]?.() ?? null }),
  );
  await waitFor("the charge", rowListed);
  await settle(() => press(ROW_ACTION));
  await waitFor("the preview", () =>
    Boolean(document.querySelector('button[type="submit"]:not(:disabled)')),
  );
  await settle(() =>
    document.querySelector<HTMLFormElement>("#register-payments")?.requestSubmit(),
  );
}

void it("confirms a payment only once the page's list shows it", async () => {
  await payOnPage();
  await waitFor("the confirmation", () => toasts.length > 0);
  assert.deepEqual(toasts, [{ title: CONFIRMATION, description: undefined, stillListed: false }]);
});

void it("confirms a saved payment even when the list never comes back", async () => {
  const answered = globalThis.fetch;
  try {
    await payOnPage(() => {
      const fetchNow = globalThis.fetch;
      globalThis.fetch = (target, init) =>
        String(target instanceof Request ? target.url : target).includes("finance.installments")
          ? new Promise(() => {})
          : fetchNow(target, init);
    });
    await settle();
    assert.equal(toasts.length, 0);
    await new Promise((resolve) => setTimeout(resolve, 1600));
    await settle();
    assert.equal(toasts[0]?.title, CONFIRMATION);
    assert.equal(toasts[0]?.description, "As cobranças ainda estão sendo atualizadas.");
  } finally {
    globalThis.fetch = answered;
  }
});
