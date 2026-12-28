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

const contract = (id: string, period: { startsOn: string; endsOn: string }): object => ({
  id,
  ...period,
  payerName: "Pagadora Inventada",
  punctualityDiscountPct: 0,
  renegotiations: [],
  schedules: [],
});
const data = {
  asOf: "2026-12-26",
  contracts: [
    contract("now", { startsOn: "2026-02-01", endsOn: "2026-12-31" }),
    contract("before", { startsOn: "2025-02-01", endsOn: "2025-12-31" }),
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
    onPlace: () => {},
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

const TERMS = {
  classLabel: null,
  stages: [],
  materialInstallmentsCents: null,
  priorMaterialPayments: [],
  tuitionInstallmentsCents: [30_000],
  firstTuitionDueDate: "2025-02-10",
  enrollmentFeeCents: 0,
  nominalMonthlyCents: 30_000,
  onTimeMonthlyCents: 30_000,
};
const schedule = (material: object | null): object => ({
  kind: "MATERIAL",
  material,
  materialName: null,
  description: "Livro",
  chargeSource: null,
  installmentCount: 1,
  uniformAmountCents: 10_000,
  collection: {},
  plannedMaterialPayments: [],
});
const person = {
  fullName: "Aluna Inventada",
  birthDate: "1990-01-01",
  cpf: "52998224725",
  phone: "11999999999",
  email: "aluna@example.test",
};
const address = { street: "Rua Inventada", number: "1", city: "Maceió", state: "AL" };

/** Asks for the file, and gives what stops it and where each thing leads. */
async function asked(
  terms: object,
  schedules: object[] = [],
): Promise<{ said: string; places: string[]; press: (name: string) => Promise<void> }> {
  const places: string[] = [];
  const own = {
    ...contract("before", { startsOn: "2025-02-01", endsOn: "2025-12-31" }),
    schedules,
    payerRole: "student",
    studentMinor: false,
    draftTerms: { ...TERMS, ...terms },
  };
  const props = {
    contractId: "before",
    open: true,
    profile: { id: "student", contact: person, address, guardian: null },
    summary: { data: { ...data, contracts: [own] }, isFetching: false, isError: false },
    onClose: () => {},
    onFinance: () => {},
    onPlace: (id: string, place: string) => places.push(`${id} ${place}`),
  } as object as Props;
  unmount = await mount(<StudentContractDialog {...props} />, () => ({ data: null }));
  const press = (name: string): Promise<void> =>
    settle(() =>
      [...document.querySelectorAll<HTMLElement>("[role=dialog] button")]
        .find((button) => button.textContent.trim() === name)!
        .click(),
    );
  await press("Baixar em Word");
  await settle();
  const said = document.querySelector("[role=dialog] [role=alert]")?.textContent ?? "";
  return { said, places, press };
}

void test("each thing the file lacks leads to where the enrollment completes it", async () => {
  const { said, places, press } = await asked({});
  assert.match(said, /TurmaEscolher turma/u);
  assert.match(said, /LivroVender livro/u);
  assert.doesNotMatch(said, /Conferir estágios|parcelas do material/u);
  await press("Escolher turma");
  await press("Vender livro");
  assert.deepEqual(places, ["before class", "before book"]);
});

void test("a charge that does not say its book is told so, with nothing impossible to do", async () => {
  const { said } = await asked({ classLabel: "Turma antiga" }, [schedule(null)]);
  assert.match(said, /não diz qual é o livro, e ainda não dá para completar/u);
  assert.doesNotMatch(said, /Vender livro|Escolher turma/u);
});
