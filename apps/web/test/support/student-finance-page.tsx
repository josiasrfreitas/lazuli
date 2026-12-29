import assert from "node:assert/strict";
import type { ReactElement } from "react";
import {
  AppRouterContext,
  type AppRouterInstance,
} from "next/dist/shared/lib/app-router-context.shared-runtime.js";
import { NuqsTestingAdapter } from "nuqs/adapters/testing";
import type { StudentLedger } from "@lazuli/validators";
import {
  blur,
  mount,
  press,
  settle,
  type as write,
  waitFor,
  type Answer,
  type Wire,
} from "./trpc-dom.js";
import { STUDENT } from "./student-ledger.js";

// The list asks it before moving to the chosen line; the shared DOM has none.
Object.assign(globalThis, { matchMedia: () => ({ matches: true }) });

const { trpc } = await import("../../src/lib/trpc.js");
const { clearTypedDrafts } = await import("../../src/lib/typed-drafts.js");
const { forgetVisit } = await import("../../src/features/students/finance/kept.js");
const { StudentFinance } = await import("../../src/features/students/finance/student-finance.js");

let unmount: (() => Promise<void>) | undefined;
/** Reads the page again, as it does when another screen changes the same money. */
export let refetch: () => void = () => {};
export let calls: string[] = [];
/** Where the page sent the person to. */
export let visited: string[] = [];
const ROUTER = { push: (href: string) => void visited.push(href) } as object as AppRouterInstance;
/** Goes to another screen: what was typed stays kept. */
export async function leavePage(): Promise<void> {
  await unmount?.();
  unmount = undefined;
}
/** Whether the browser asks before the page is loaded again. */
export const asksToLeave = (): boolean =>
  !globalThis.window.dispatchEvent(
    new globalThis.window.Event("beforeunload", { cancelable: true }),
  );
export async function closePage(): Promise<void> {
  await leavePage();
  calls = [];
  visited = [];
  clearTypedDrafts();
  forgetVisit();
}

function Reader(): ReactElement | null {
  const utils = trpc.useUtils();
  refetch = () => void utils.finance.studentLedger.invalidate();
  return null;
}
/** The whole page over a fake wire; what no answer names comes back empty. */
export async function openPage(
  read: () => StudentLedger,
  {
    search = "",
    answers = {},
    onWrite,
  }: { search?: string; answers?: Record<string, Wire>; onWrite?: Answer } = {},
): Promise<void> {
  unmount = await mount(
    <NuqsTestingAdapter hasMemory searchParams={search}>
      <AppRouterContext.Provider value={ROUTER}>
        <Reader />
        <StudentFinance studentId={STUDENT} studentName="Aluna Inventada" />
      </AppRouterContext.Provider>
    </NuqsTestingAdapter>,
    (path, input) => {
      calls.push(path);
      if (
        onWrite &&
        (/(?:StudentLedger|setContractSignature|createPaymentMethod)$/u.test(path) ||
          (path === "finance.studentLedgerCommand" && !(path in answers)))
      )
        return onWrite(path, input);
      return {
        data: path === "finance.studentLedger" ? read() : (answers[path] ?? null),
      };
    },
  );
  await waitFor("the page", () => document.querySelector("aside button") !== null);
}
export const rowOf = (due: string): HTMLElement | undefined =>
  [...document.querySelectorAll<HTMLElement>("tbody tr")].find(
    (row) =>
      !row.closest("[role=dialog]") &&
      // Lines of the list, not the enrollment above them.
      row.querySelectorAll("td")[2]?.textContent?.includes(due),
  );
export const said = (node: Element | null | undefined): string =>
  (node?.textContent ?? "").replaceAll("\u00A0", " ");
export const panel = (): HTMLElement => document.querySelector<HTMLElement>("aside form")!;
export const submit = (): HTMLButtonElement =>
  panel().querySelector<HTMLButtonElement>("button[type=submit]")!;
export const fieldOf = (label: string, inside: Element = panel()): HTMLInputElement => {
  const id = [...inside.querySelectorAll("label")]
    .find((item) => item.textContent === label)
    ?.getAttribute("for");
  const found = id ? document.querySelector(`[id="${id}"]`) : null;
  assert.ok(found, `field ${label}`);
  return found as HTMLInputElement;
};
export const fillIn = (
  inside: Element,
  { label, value }: { label: string; value: string },
): Promise<void> => settle(() => write(`[id="${fieldOf(label, inside).id}"]`, value));
export const fill = (label: string, value: string): Promise<void> =>
  fillIn(panel(), { label, value });
/** Goes to another field, which is when what is wrong is said. */
export const leave = (label: string): Promise<void> => settle(() => blur(fieldOf(label)));
export const check = (label: string): Promise<void> =>
  settle(() => {
    const line = [...panel().querySelectorAll("label")].find((item) => said(item).includes(label));
    assert.ok(line, `option ${label}`);
    line.querySelector<HTMLElement>("[role=checkbox]")!.click();
  });
export async function openCharge(due: string, tab?: string): Promise<void> {
  await settle(() => rowOf(due)!.querySelector<HTMLElement>("td:nth-child(2) button")!.click());
  if (tab) await settle(() => press(tab));
}
