import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { mount, settle } from "../support/trpc-dom.js";

const { StudentContractDialog } =
  await import("../../src/features/students/profile/student-contract-dialog.js");
type Props = Parameters<typeof StudentContractDialog>[0];

let unmount: (() => Promise<void>) | undefined;
afterEach(async () => {
  await unmount?.();
  unmount = undefined;
});

const contract = (id: string, startsOn: string, endsOn: string): object => ({
  id,
  startsOn,
  endsOn,
  payerName: "Pagadora Inventada",
  punctualityDiscountPct: 0,
  renegotiations: [],
  schedules: [],
});
const data = {
  asOf: "2026-12-26",
  contracts: [
    contract("now", "2026-02-01", "2026-12-31"),
    contract("before", "2025-02-01", "2025-12-31"),
  ],
};
async function shown(contractId: string | null, isFetching = false): Promise<string> {
  const props = {
    contractId,
    open: true,
    profile: { contact: { fullName: "Aluna Inventada" } },
    summary: { data, isFetching, isError: false },
    onClose: () => {},
    onFinance: () => {},
  } as object as Props;
  unmount = await mount(<StudentContractDialog {...props} />, () => ({ data: null }));
  await settle(() => {});
  return document.querySelector("[role=dialog]")?.textContent ?? "";
}

void test("the contract of an enrollment opens that very one, also when it is over", async () => {
  const words = await shown("before");
  assert.match(words, /Fevereiro de 2025/u);
  assert.doesNotMatch(words, /Fevereiro de 2026/u);
});

void test("without an enrollment it is the contract in force", async () => {
  assert.match(await shown(null), /Fevereiro de 2026/u);
});

void test("another contract never stands in for one that is not there", async () => {
  const words = await shown("gone");
  assert.match(words, /Contrato não encontrado ou encerrado/u);
  assert.doesNotMatch(words, /Pagadora Inventada/u);
});

void test("one just written is waited for", async () => {
  assert.doesNotMatch(await shown("gone", true), /não encontrado|Pagadora Inventada/u);
});
