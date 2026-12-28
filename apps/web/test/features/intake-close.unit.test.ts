import assert from "node:assert/strict";
import { it } from "node:test";
import { createRequestSave } from "../../src/features/students/new-student/new-student-request-save.js";
import { emptyContractFields } from "../../src/features/contracts/contract-form-model.js";
import { setupValidation } from "../../src/features/contracts/contract-setup-model.js";
import type { IntakePendingItem } from "../../src/features/students/new-student/new-student-save.js";
import { initialNewStudentState } from "../../src/features/students/new-student/reducer.js";

type Context = Parameters<typeof createRequestSave>[0];
// Only the collaborators used by save preparation are supplied here.
type SavedInput = Parameters<Context["persistence"]["persist"]>[0];
type Scenario = {
  request: ReturnType<typeof createRequestSave>;
  confirmations: {
    items: IntakePendingItem[];
    blocking: { label: string; step: string; field?: string }[];
    input?: { allowPending: boolean };
  }[];
  persisted: SavedInput[];
  errors: string[];
  context: Context;
};
function scenario(
  step: "student" | "pedagogy" | "contract" | "review",
  complete = false,
): Scenario {
  const confirmations: Scenario["confirmations"] = [];
  const persisted: SavedInput[] = [];
  const errors: string[] = [];
  const context = {
    identity: {
      state: {
        ...initialNewStudentState,
        fields: {
          ...initialNewStudentState.fields,
          fullName: "Maria Silva",
          birthDate: "01/05/1990",
          rg: "1234567",
          phone: "82999990000",
        },
      },
      selectedId: "",
      stageId: null,
      candidateId: null,
      draftLead: null,
    },
    flow: {
      busy: { current: false },
      step,
      commandId: "09444c84-c30d-4c2f-9827-29428c489e81",
      setError: (error: string) => errors.push(error),
      setConfirmation: (value: (typeof confirmations)[number]) => confirmations.push(value),
    },
    contractData: {
      contract: { fields: {}, commandId: { current: "09444c84-c30d-4c2f-9827-29428c489e81" } },
    },
    classes: {
      blockedLead: false,
      options: { isFetching: false },
      selected: undefined,
      waitingPlacement: false,
    },
    documents: {
      query: {
        data: {
          files: [{ kind: "student" }, { kind: "residence" }, { kind: "photo" }],
        },
      },
    },
    existing: {
      existing: { data: undefined },
      existingEnrollment: complete ? {} : undefined,
      existingContract: complete ? {} : undefined,
    },
    navigation: { validateStudent: () => true },
    persistence: {
      persist: (value: SavedInput) => {
        persisted.push(value);
      },
    },
    today: "2026-10-29",
    existingStudentId: complete ? "09444c84-c30d-4c2f-9827-29428c489e81" : undefined,
  } as object as Context;
  return { request: createRequestSave(context), confirmations, persisted, errors, context };
}

for (const step of ["student", "pedagogy", "contract"] as const) {
  void it(`closing from ${step} offers pending save without persisting`, () => {
    const state = scenario(step);
    assert.equal(state.request(false, true), true);
    assert.deepEqual(state.confirmations[0]?.items, [
      { kind: "class", label: "Definir a turma na página do aluno." },
      {
        kind: "contract",
        label: "Concluir o contrato. Os dados do contrato em rascunho não serão salvos.",
      },
    ]);
    assert.equal(state.confirmations[0]?.input?.allowPending, true);
    assert.deepEqual(state.persisted, []);
    assert.deepEqual(state.errors, [""]);
  });
}

void it("closing a complete registration still requires confirmation", () => {
  const state = scenario("contract", true);
  assert.equal(state.request(false, true), true);
  assert.deepEqual(state.confirmations[0]?.items, []);
  assert.deepEqual(state.persisted, []);
});

void it("offers review from any step", () => {
  const state = scenario("student");
  assert.equal(state.request(false), true);
  assert.equal(state.confirmations.length, 1);
  assert.deepEqual(state.persisted, []);
});

void it("cannot prepare a pending save while a mutation is running", () => {
  const state = scenario("student");
  state.context.flow.busy.current = true;
  assert.equal(state.request(false, true), false);
  assert.deepEqual(state.confirmations, []);
  assert.deepEqual(state.persisted, []);
});

void it("lists incomplete identity as blocking while allowing deferred items", () => {
  const state = scenario("pedagogy");
  state.context.identity.state.fields.fullName = "";
  assert.equal(state.request(false, true), true);
  assert.equal(state.confirmations[0]?.blocking[0]?.field, "fullName");
  assert.equal(state.confirmations[0]?.blocking[0]?.step, "student");
  assert.equal(state.confirmations[0]?.items.length, 2);
  assert.equal(state.confirmations[0]?.input, undefined);
  assert.deepEqual(state.persisted, []);
});

void it("closing a partial address permits optional empty fields", () => {
  const state = scenario("student");
  state.context.identity.state.fields.address = {
    street: "Rua das Flores",
    number: "",
    complement: "",
    neighborhood: "",
    city: "Maceió",
    state: "AL",
    postalCode: "",
  };
  assert.equal(state.request(false, true), true);
  assert.equal(state.confirmations.length, 1);
  assert.deepEqual(state.errors, [""]);
});

void it("finishes from the review at once, because everything pending was already on the screen", () => {
  const state = scenario("review", true);
  assert.equal(state.request(true), true);
  assert.equal(state.persisted.length, 1);
  assert.deepEqual(state.confirmations, []);
});

void it("still asks when the review is closed or has something that blocks", () => {
  const closing = scenario("review", true);
  assert.equal(closing.request(false, true), true);
  assert.deepEqual(closing.persisted, []);
  assert.equal(closing.confirmations.length, 1);
  const blocked = scenario("review");
  blocked.context.identity.state.fields.fullName = "";
  assert.equal(blocked.request(true), true);
  assert.deepEqual(blocked.persisted, []);
  assert.equal(blocked.confirmations[0]?.blocking[0]?.field, "fullName");
});

const offer = {
  tuitionCeilingCents: 25_000,
  maximumDiscountPct: 20,
  punctualityDiscountPct: 0,
  interestRatePctMonthly: 1,
  cancellationFeePct: 20,
};
const contractFields = {
  ...emptyContractFields,
  materialPayment: "NONE",
  payerMode: "create",
  payerName: "Maria Silva",
  payerRg: "1234567",
  payerPhone: "82999990000",
  agreedOn: "29/10/2026",
  firstDueDate: "01/11/2026",
  endsOn: "01/11/2027",
  monthlyAmount: "250.00",
};
type Terms = Context["contractData"]["terms"];
/** The review with a contract written in the form, and what it asked to confirm. */
function contractScenario(
  fields: Partial<typeof contractFields>,
  step: "contract" | "review" = "review",
): Scenario & { asked: string[]; terms: Terms } {
  const state = scenario(step);
  const asked: string[] = [];
  const terms: Terms = {
    confirmedKey: "",
    asked: { key: "", times: 0 },
    confirm: () => {},
    ask: (key) => asked.push(key),
  };
  Object.assign(state.context.contractData, { terms, offer: { data: offer } });
  Object.assign(state.context.contractData.contract, {
    fields: { ...contractFields, ...fields },
    commandId: { current: "09444c84-c30d-4c2f-9827-29428c489e82" },
    setErrors: (errors: object) => state.errors.push(...Object.values(errors).map(String)),
  });
  return { ...state, asked, terms };
}

for (const [name, fields, sent] of [
  ["R$ 25 under a R$ 200 floor", { monthlyAmount: "25.00" }, { monthlyAmountCents: 2500 }],
  [
    "120 installments in 12 months",
    { paymentPlan: "special", installmentCount: "120" },
    { installmentCount: 120 },
  ],
] as const) {
  void it(`registers ${name} after the person confirms it`, () => {
    const commandId = "09444c84-c30d-4c2f-9827-29428c489e81";
    const typed = { ...contractFields, studentMode: "create", ...fields };
    // The contract step itself has nothing against these values.
    const errors = setupValidation({ fields: typed, commandId, offer });
    assert.equal(errors.monthlyAmount, undefined);
    assert.equal(errors.installmentCount, undefined);

    const state = contractScenario(fields);
    state.request(true);
    assert.equal(state.asked.length, 1);
    assert.equal(state.persisted.length, 0);
    assert.equal(state.confirmations.length, 0);

    state.terms.confirmedKey = state.asked[0] ?? "";
    state.request(true);
    assert.equal(state.asked.length, 1);
    assert.deepEqual(state.errors, [""]);
    const contract = state.persisted[0]?.contract;
    assert.deepEqual({ ...contract, ...sent }, contract);
  });
}

void it("registers usual values without asking", () => {
  const state = contractScenario({});
  state.request(true);
  assert.deepEqual(state.asked, []);
  assert.equal(state.persisted.length, 1);
});

void it("leads to the review when unusual values are finished from another step", () => {
  const state = contractScenario({ monthlyAmount: "25.00" }, "contract");
  state.request(true);
  assert.deepEqual(state.confirmations[0]?.blocking, [
    { label: "Confirme os valores para concluir.", step: "review" },
  ]);
  assert.deepEqual(state.persisted, []);
});

void it("refuses an impossible amount even with a confirmation", () => {
  (globalThis as { requestAnimationFrame?: object }).requestAnimationFrame ??= () => 0;
  const state = contractScenario({ monthlyAmount: "-25.00" });
  state.request(true);
  assert.deepEqual(state.asked, []);
  assert.deepEqual(state.persisted, []);
  assert.equal(state.confirmations[0]?.blocking[0]?.step, "contract");
});
