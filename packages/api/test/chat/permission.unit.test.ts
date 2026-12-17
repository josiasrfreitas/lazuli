import { messageText } from "../../src/chat/history.js";
import assert from "node:assert/strict";
import { it } from "node:test";

import type { Context, StaffUser } from "@lazuli/api";

import { chatAccessFor } from "../../src/chat/access.js";
import { chatCatalog } from "../../src/catalog/client.js";
import { createAnswer } from "../../src/catalog/model/answer.js";
import { createChatTools, chatInstructions, type Writer } from "../../src/chat/tools.js";
import { hasCapability } from "@lazuli/auth/capabilities";
import {
  chatRequest,
  datasetStep,
  memoryChatStore,
  MEMORY_SESSION_ID,
  memoryResponder,
  readUiChunks,
  scriptedChatModel,
  toolCallStep,
  textStep,
} from "../support/chat-test-support.js";
import { contextFor, TEACHER_FIXTURE } from "../support/support.js";

const SYSTEM_ADMIN: StaffUser = {
  id: "00000000-0000-0000-0000-0000000005ad",
  name: "Administradora do Sistema de Teste",
  email: "system-admin@example.com",
  role: "SYSTEM_ADMIN",
  isEnabled: true,
};
const NOW = new Date("2026-12-13T15:00:00Z");
const QUESTION = "Quanto faturamos por mês no último semestre?";
const SEMESTER = { startMonth: "2026-07", endMonth: "2026-12" };
const USAGE = { input: 10, output: 5 };

/** Stands in for the database: these tests observe what reaches the model and the browser. */
function systemAdminContext(): Context {
  const db = { chatUsage: { create: () => Promise.resolve({}) } };
  return { db: db as object as Context["db"], staffUser: SYSTEM_ADMIN, now: NOW };
}

function allowed(role: StaffUser["role"], viewAs?: Parameters<typeof chatAccessFor>[1]): boolean {
  return hasCapability(chatAccessFor({ ...SYSTEM_ADMIN, role }, viewAs).role, "revenue-totals");
}

void it("lets a simulated profile only narrow the access of a real SYSTEM_ADMIN", () => {
  assert.equal(allowed("SYSTEM_ADMIN"), true);
  assert.equal(allowed("SYSTEM_ADMIN", "dev"), true);
  assert.equal(allowed("SYSTEM_ADMIN", "admin"), true);
  assert.equal(allowed("SYSTEM_ADMIN", "restricted-admin"), false);
  assert.equal(allowed("SYSTEM_ADMIN", "operations"), false);
  // Any other identity keeps its own access: a simulated profile neither grants nor narrows.
  assert.equal(allowed("ADMIN"), true);
  assert.equal(allowed("ADMIN", "operations"), true);
  for (const role of ["SECRETARY", "TEACHER", "COORDINATOR"] as const) {
    assert.equal(allowed(role), false);
    assert.equal(allowed(role, "dev"), false);
    assert.equal(allowed(role, "admin"), false);
  }
});

void it("refuses a teacher even with an individual grant and simulated profile", async () => {
  const store = memoryChatStore({ allowedUserIds: [TEACHER_FIXTURE.id] });
  const model = scriptedChatModel([
    toolCallStep(SEMESTER, USAGE),
    textStep("Você não tem permissão para ver esse dado.", USAGE),
  ]);
  const response = await memoryResponder(
    { createModel: () => model, allowSimulatedProfile: true },
    store,
  )(contextFor(TEACHER_FIXTURE), chatRequest({ question: QUESTION, viewAs: "dev" }));
  assert.equal(response.status, 403);
  assert.equal(model.doStreamCalls.length, 0);
});

void it("rejects a simulated profile that is not in the lab's list", async () => {
  const response = await memoryResponder({
    createModel: () => scriptedChatModel([textStep("Olá", USAGE)]),
    allowSimulatedProfile: true,
  })(systemAdminContext(), chatRequest({ question: QUESTION, viewAs: "owner" }));
  assert.equal(response.status, 400);
});

void it("sends the refusal to the interface as a result and only the bare fact to the model", async () => {
  const model = scriptedChatModel([
    toolCallStep(SEMESTER, USAGE),
    textStep("Você não tem permissão para ver dados de faturamento.", USAGE),
  ]);
  const response = await memoryResponder({
    createModel: () => model,
    allowSimulatedProfile: true,
  })(systemAdminContext(), chatRequest({ question: QUESTION, viewAs: "restricted-admin" }));
  const chunks = await readUiChunks(response);

  assert.ok(chunks.some((chunk) => chunk.data?.result?.status === "denied"));
  assert.doesNotMatch(JSON.stringify(model.doStreamCalls[0]), /receita_mensal/u);
  assert.equal(model.doStreamCalls.length, 1);
});

void it("registers exactly the model tools reviewed as read-only", () => {
  const client = chatCatalog({ staffUser: SYSTEM_ADMIN }, memoryChatStore().readTool);
  const options = {
    writer: { write: () => {} },
    answer: createAnswer(client),
    simulate: false,
    ids: [],
    calls: [],
  };
  const reviewed = { compor: "read-only", consultar: "read-only" } satisfies Record<
    keyof NonNullable<ReturnType<typeof createChatTools>>,
    "read-only"
  >;
  assert.deepEqual(Object.keys(createChatTools(client, options) ?? {}), ["consultar"]);
  const history = [
    {
      request: { dataset: "fixed", key: "receita_mensal", measures: [], filters: [], groupBy: [] },
      axes: [],
      fields: [],
      totals: {},
      rows: [],
      today: "2026-12-14",
      omitted: 0,
      withheld: 0,
      displayed: true,
    },
  ] satisfies import("../../src/chat/evidence.js").Evidence[];
  assert.deepEqual(
    Object.keys(createChatTools(client, { ...options, history }) ?? {}),
    Object.keys(reviewed),
  );
});
void it("omits the tool for an empty listing and explains the lack of access", () => {
  const empty = chatCatalog({ staffUser: TEACHER_FIXTURE }, memoryChatStore().readTool);
  const options = {
    writer: { write: () => {} },
    answer: createAnswer(empty),
    simulate: false,
    ids: [],
    calls: [],
  };

  assert.equal(createChatTools(empty, options), undefined);
  assert.match(chatInstructions("2026-12-14", { client: empty }), /Sem acesso a dados/u);
});

function instructions(staffUser: StaffUser): string {
  return chatInstructions("2026-12-14", {
    client: chatCatalog({ staffUser }, memoryChatStore().readTool),
    plan: { access: staffUser, read: undefined, selected: false },
  });
}

function assertGap(staff: StaffUser): void {
  const prompt = instructions(staff);
  assert.ok(prompt.includes("Se o recorte não estiver disponível"), staff.role);
  assert.doesNotMatch(prompt, /Sem acesso aos dados financeiros|pelo título/u);
}

function assertRefusal(staff: StaffUser): void {
  const prompt = instructions(staff);
  assert.ok(
    prompt.includes('um único bloco text contendo exatamente "Sem acesso aos dados financeiros."'),
    staff.role,
  );
  assert.doesNotMatch(prompt, /Ainda não tenho esse recorte/u);
}

void it("calls a missing financial cut a gap, and only a lack of revenue access a refusal", () => {
  assertGap(SYSTEM_ADMIN);
  assertGap({ ...SYSTEM_ADMIN, role: "ADMIN" });
  assertRefusal(chatAccessFor(SYSTEM_ADMIN, "restricted-admin"));
  assertRefusal({ ...SYSTEM_ADMIN, role: "COORDINATOR" });
  assertRefusal({ ...SYSTEM_ADMIN, role: "SECRETARY" });
  const empty = instructions(TEACHER_FIXTURE);
  assert.match(empty, /Sem acesso a dados/u);
  assert.doesNotMatch(empty, /Ainda não tenho esse recorte|Sem acesso aos dados financeiros/u);
});
void it("never offers or runs pending reads for a chat administrator", async () => {
  const client = chatCatalog({ staffUser: SYSTEM_ADMIN }, memoryChatStore().readTool);
  assert.equal(
    client.list().items.some((item) => item.provenance.kind === "new-pending"),
    false,
  );
  assert.match(instructions(SYSTEM_ADMIN), /Despesas mensais/u);
  assert.doesNotMatch(instructions(chatAccessFor(SYSTEM_ADMIN, "operations")), /Despesas mensais/u);
  const hidden = await client.run("despesas_mensais");
  assert.equal(hidden.status, "invalid");
});

void it("drops invalid blocks and charges at most one correction", async () => {
  const store = memoryChatStore();
  const invalid =
    '{"blocks":[{"type":"table","result":"private_call","columns":["private_column"]}]}';
  const model = scriptedChatModel([textStep(invalid, USAGE), textStep(invalid, USAGE)]);
  const response = await memoryResponder({ createModel: () => model }, store)(
    systemAdminContext(),
    chatRequest({ question: QUESTION }),
  );
  const body = await response.text();
  assert.match(body, /data-invalid/u);
  assert.doesNotMatch(body, /private_call|private_column|data-blocks/u);
  assert.equal(model.doStreamCalls.length, 2);
  assert.equal(store.records.at(-1)?.modelRequests, 2);
});

void it("plans a single local dataset answer without forwarding private rows or invented numbers", async () => {
  const id = SYSTEM_ADMIN.id;
  const input = {
    groupBy: ["mes", "turma"],
    measures: ["parcela.previsto", "parcela.ticket"],
    period: { from: "2020-01", to: "2020-02" },
    limit: 1,
    sort: { column: "parcela.ticket", direction: "desc" },
    filters: [{ column: "pagador", operator: "eq", value: id }],
  };
  const prompts = [];
  for (const amount of [0, 12345]) {
    const store = memoryChatStore();
    let reads = 0;
    store.dataset = async ({ staffUser: access, onAggregate }, raw) => {
      onAggregate?.({ axes: ["Mês", "Turma"], measures: ["Previsto", "Ticket médio"] });
      reads++;
      assert.deepEqual(raw, {
        ...input,

        dataset: "recebiveis",
      });
      assert.equal(access.role, SYSTEM_ADMIN.role);
      const { projectFacts, validateFacts } = await import("../../src/agent-data/index.js");
      return projectFacts(
        validateFacts({ staffUser: access, client: "chat" }, raw)!,
        amount
          ? [
              {
                mes: "2020-01",
                turma: "Turma privada",
                "parcela.previsto": amount,
                "parcela.ticket": amount,
                pagadores: 1,
              },
            ]
          : [],
      );
    };
    const model = scriptedChatModel([datasetStep(input, USAGE)]);
    const response = await memoryResponder({ createModel: () => model }, store)(
      systemAdminContext(),
      chatRequest({ question: "Receita por turma e ticket médio?" }),
    );
    const chunks = await readUiChunks(response);
    const body = JSON.stringify(chunks);
    assert.deepEqual(
      chunks
        .filter((chunk) => chunk.type === "data-catalog")
        .map((chunk) => chunk.data?.result?.status),
      ["ok"],
    );
    assert.doesNotMatch(body, /"aggregate":/u);
    assert.ok(!chunks.some((chunk) => chunk.type === "data-blocks"));
    assert.equal(reads, 1);
    assert.equal(model.doStreamCalls.length, 1);
    assert.doesNotMatch(body, /987654321/u);
    assert.equal(body.includes("Turma privada"), Boolean(amount));
    assert.deepEqual(store.records.at(-1)?.toolCalls[0]?.input, {
      dataset: "recebiveis",
      groupBy: input.groupBy,
      measures: input.measures,
      dataClasses: ["revenue-totals", "revenue-totals", "contracts-receivables"],
      filters: ["pagador"],
      limit: 1,
      hasPeriod: true,
      sort: input.sort,
      rowCount: amount ? 1 : 0,
    });
    assert.equal(store.records.at(-1)?.toolCalls[0]?.dataClass, "revenue-totals");
    prompts.push(JSON.stringify(model.doStreamCalls));
  }
  assert.equal(prompts[0], prompts[1]);
  assert.match(prompts[0]!, /fatos/u);
});
void it("refuses unknown dimensions and missing permissions before reading", async () => {
  const store = memoryChatStore();
  store.dataset = () => assert.fail("unexpected read");
  for (const [key, measure] of [
    ["turma", "parcela.saldo"],
    ["inexistente", "parcela.saldo"],
    ["pagador", "parcela.previsto"],
  ] as const) {
    const model = scriptedChatModel([datasetStep({ groupBy: [key], measures: [measure] }, USAGE)]);
    const response = await memoryResponder(
      { createModel: () => model, allowSimulatedProfile: true },
      store,
    )(systemAdminContext(), chatRequest({ question: QUESTION, viewAs: "restricted-admin" }));
    assert.match(await response.text(), /not_permitted|unknown_axis/u);
    assert.equal(store.records.at(-1)?.toolCalls[0]?.outcome, "denied");
    assert.equal(model.doStreamCalls.length, 1);
  }
});

void it("refuses teacher performance without suggesting another grouping", async () => {
  for (const viewAs of ["restricted-admin", "operations"] as const) {
    const store = memoryChatStore();
    store.dataset = () => assert.fail("unexpected read");
    const input = { groupBy: ["mes", "turma.professor"], measures: ["chamada.frequencia"] };
    const model = scriptedChatModel([datasetStep(input, { ...USAGE, key: "fatos" })]);
    const response = await memoryResponder(
      { createModel: () => model, allowSimulatedProfile: true },
      store,
    )(systemAdminContext(), chatRequest({ question: "Qual a frequência por professor?", viewAs }));
    assert.match(await response.text(), /Você não tem permissão para consultar esses dados/u);
    assert.equal(store.records.at(-1)?.toolCalls[0]?.outcome, "denied");
    assert.equal(model.doStreamCalls.length, 1);
  }
});

void it("logs a failed payer read as an error without changing its public refusal", async () => {
  const store = memoryChatStore();
  store.dataset = () => Promise.reject(new Error("internal"));
  const model = scriptedChatModel([
    datasetStep({ groupBy: ["pagador"], measures: ["parcela.saldo"] }, USAGE),
  ]);
  const response = await memoryResponder({ createModel: () => model }, store)(
    systemAdminContext(),
    chatRequest({ question: QUESTION }),
  );
  const chunks = await readUiChunks(response);
  assert.deepEqual(
    chunks
      .filter((chunk) => chunk.type === "data-catalog")
      .map((chunk) => chunk.data?.result?.status),
    ["invalid"],
  );
  assert.match(JSON.stringify(chunks), /Consulta indisponível/u);
  const call = store.records.at(-1)?.toolCalls[0];
  assert.equal(call?.outcome, "error");
  assert.equal(call?.dataClass, "contracts-receivables");
  assert.deepEqual(call?.input, {
    dataset: "recebiveis",
    groupBy: ["pagador"],
    measures: ["parcela.saldo"],
    dataClasses: ["contracts-receivables"],
    filters: [],
    limit: 500,
    hasPeriod: false,
  });
});

void it("keeps fixed parameters in the compact catalog after the facts within the input budget", () => {
  const client = chatCatalog({ staffUser: SYSTEM_ADMIN }, memoryChatStore().readTool);
  const plan = { access: SYSTEM_ADMIN, read: undefined, selected: false };
  const listing = chatInstructions("2026-12-14", { client, plan });
  assert.doesNotMatch(listing, /saldo_vencido|alunos_por_idade/u);
  assert.match(
    listing,
    /Entradas no caixa.*pagamento.recebido.*Previsto.*parcela.previsto.*Taxa de recebimento.*parcela.taxa_recebimento/u,
  );
  const lines = listing.split("\n");
  for (const item of client.list("model").items) {
    const line = lines.find((entry) => entry.startsWith(item.key + ": "));
    if (
      [
        "saldo_vencido",
        "atraso_por_faixa",
        "receita_mensal",
        "frequencia_turma",
        "parcelas_vencidas",
        "posicao_recebiveis",
      ].includes(item.key)
    ) {
      assert.equal(line, undefined);
      continue;
    }
    assert.ok(line);
    assert.ok(line.includes(`groupBy[${item.groupBy.min}..${item.groupBy.max}]`));
    assert.ok(line.includes("padrão [" + item.groupBy.default.join(",") + "]"));
    for (const column of item.columns) assert.ok(line.includes(column.name + ":" + column.type));
    for (const dimension of item.dimensions) assert.ok(line.includes(dimension.name));
    for (const filter of item.filters) {
      assert.ok(line.includes(filter.name));
      for (const value of filter.values ?? []) assert.ok(line.includes(value));
    }
    assert.ok(listing.indexOf(line) > listing.indexOf("fatos: Parcela"));
  }
  assert.ok(Buffer.byteLength(listing) < 20_000);
});

void it("keeps the fact registry in the 20 KB prompt and narrows discovery by profile", () => {
  for (const profile of ["dev", "admin", "restricted-admin", "operations"] as const) {
    const access = chatAccessFor(SYSTEM_ADMIN, profile);
    const client = chatCatalog({ staffUser: access }, memoryChatStore().readTool);
    const prompt = chatInstructions("2026-12-14", {
      client,
      plan: { access, read: undefined, selected: false },
    });
    assert.ok(Buffer.byteLength(prompt) < 20_000);
    assert.match(prompt, /Sem chamar a ferramenta/u);
    assert.match(prompt, /recuse relatos individuais, dados pessoais e envio de listas nominais/u);
    assert.match(prompt, /Não substitua o pedido por outros dados ou agregados/u);
    assert.doesNotMatch(prompt, /Use consultar e|usando consultar|Para dados, consulte uma vez/u);
    assert.match(prompt, /chamada.frequencia:ratio/u);
    assert.match(prompt, /matricula.ativos:people/u);
    assert.match(prompt, /aluno.total:people/u);
    assert.match(prompt, /interessado.alunos:people/u);
    assert.match(prompt, /pct_change/u);
    assert.equal(
      prompt.includes("Por professor: professor"),
      profile === "admin" || profile === "dev",
    );
    assert.equal(prompt.includes("parcela.previsto:"), profile === "admin" || profile === "dev");
    assert.equal(prompt.includes("parcela.saldo:"), profile !== "operations");
  }
});

type ToolSchema = {
  type?: string;
  properties?: Record<string, ToolSchema>;
  required?: string[];
  additionalProperties?: boolean;
  anyOf?: ToolSchema[];
  enum?: string[];
};
function assertClosedObjects(schema: ToolSchema): void {
  if (schema.type === "object") assert.equal(schema.additionalProperties, false);
  if (schema.enum) {
    assert.ok(schema.enum.length > 0);
    assert.equal(new Set(schema.enum).size, schema.enum.length);
  }
  for (const child of Object.values(schema)) {
    if (child && typeof child === "object") assertClosedObjects(child as ToolSchema);
  }
}
void it("sends an Anthropic object root and OpenAI-compatible nested alternatives to the provider", async () => {
  const model = scriptedChatModel([
    datasetStep({ groupBy: ["turma"], measures: ["chamada.frequencia"] }, USAGE),
  ]);
  const response = await memoryResponder({ createModel: () => model })(
    systemAdminContext(),
    chatRequest({ question: QUESTION }),
  );
  await response.text();
  const tool = model.doStreamCalls[0]?.tools?.find(
    (entry) => entry.type === "function" && entry.name === "consultar",
  );
  assert.strictEqual(tool?.type, "function");
  assert.match(tool.description ?? "", /Prefira key fatos.*groupBy.*filters/su);
  const schema = tool.inputSchema as ToolSchema;
  assert.equal(schema.type, "object");
  assert.deepEqual(schema.required, ["pedido"]);
  assert.deepEqual(Object.keys(schema.properties ?? {}), ["pedido"]);
  for (const keyword of ["anyOf", "oneOf", "allOf", "if", "then", "else"])
    assert.equal(Object.hasOwn(schema, keyword), false, keyword);
  assertClosedObjects(schema);
  const variants = schema.properties!.pedido!.anyOf!;
  assert.equal(variants.length, 2);
  assert.deepEqual(variants[0]!.properties!.key!.enum, ["fatos"]);
  const fixedKeys = variants[1]!.properties!.key!.enum!;
  assert.ok(!fixedKeys.includes("saldo_vencido"));
  for (const key of [
    "receita_mensal",
    "atraso_por_faixa",
    "frequencia_turma",
    "parcelas_vencidas",
    "posicao_recebiveis",
  ])
    assert.ok(!fixedKeys.includes(key), key);
  const prompt = JSON.stringify(model.doStreamCalls[0]);
  assert.match(prompt, /renda familiar/u);
  assert.match(prompt, /trilha e estágio/u);
  assert.match(prompt, /Aulas sem registro/u);
  assert.ok(!fixedKeys.includes("recebiveis"));
});

for (const reason of ["TimeoutError", "AbortError"]) {
  void it(
    "closes a pending catalog part on " + reason + " without publishing late data",
    async () => {
      const store = memoryChatStore();
      const client = chatCatalog({ staffUser: SYSTEM_ADMIN }, store.readTool);
      const controller = new AbortController();
      const writes: Parameters<Writer["write"]>[0][] = [];
      const read = Promise.resolve({ status: "error" } as const);
      const tools = createChatTools(client, {
        writer: { write: (chunk) => writes.push(chunk) },
        answer: createAnswer(client),
        simulate: false,
        ids: [],
        calls: [],
        plan: { access: SYSTEM_ADMIN, selected: false, read: () => read },
      });
      const execution = tools?.consultar.execute?.(
        {
          pedido: {
            key: "recebiveis",
            input: { groupBy: ["turma"], measures: ["parcela.previsto"] },
          },
        },
        { toolCallId: "call", context: undefined, messages: [], abortSignal: controller.signal },
      );
      assert.ok(execution instanceof Promise);
      const part = { type: "data-catalog", id: "1", data: { title: "Análise" } };
      assert.deepEqual(writes, []);
      controller.abort(new DOMException("cancelled", reason));
      assert.deepEqual(writes, [{ ...part, data: { ...part.data, result: { status: "error" } } }]);
      await assert.rejects(execution, { name: reason });
      assert.equal(writes.length, 1);
    },
  );
}

void it("answers revenue and ticket by class, then by its professor locally", async () => {
  const store = memoryChatStore();
  const measures = ["parcela.previsto", "parcela.ticket"];
  const model = scriptedChatModel(
    ["turma", "professor"].flatMap((axis) => [
      datasetStep({ groupBy: [axis], measures, form: "table" }, USAGE),
      textStep("{{abertura:dados}}.", USAGE),
    ]),
  );
  const respond = memoryResponder({ createModel: () => model }, store);
  const { projectFacts, validateFacts } = await import("../../src/agent-data/index.js");
  store.dataset = ({ staffUser }, input) => {
    const request = validateFacts({ staffUser, client: "chat" }, input)!;
    return Promise.resolve(
      projectFacts(request, [
        {
          turma: "TC1-TER/QUI-18",
          professor: "Docente de teste",
          professor_id: SYSTEM_ADMIN.id,
          "parcela.previsto": 600,
          "parcela.ticket": 200,
        },
      ]),
    );
  };
  const question = "receita por turma e ticket médio";
  const first = await readUiChunks(await respond(systemAdminContext(), chatRequest({ question })));
  assert.match(JSON.stringify(first), /TC1-TER\/QUI-18/u);
  const start = store.startTurn;
  store.startTurn = async (turn) => {
    const state = await start(turn);
    return state && { ...state, history: [{ role: "user", content: question }] };
  };
  const second = await readUiChunks(
    await respond(
      systemAdminContext(),
      chatRequest({ question: "faz a coluna turma ser o professor dela" }),
    ),
  );
  const body = JSON.stringify(second);
  assert.match(body, /"professor":"Docente de teste"/u);
  assert.match(body, /"form":"table"/u);
  assert.doesNotMatch(JSON.stringify(model.doStreamCalls), /Docente de teste/u);
});

void it("reformulates an unknown path once and renders only the corrected local table", async () => {
  const store = memoryChatStore();
  const invalid = { groupBy: ["turma.segredo"], measures: ["aluno.total"] };
  const valid = { ...invalid, groupBy: ["turma.professor"], form: "table" };
  let reads = 0;
  store.dataset = async ({ staffUser }, raw) => {
    reads++;
    const { projectFacts, validateFacts } = await import("../../src/agent-data/index.js");
    return projectFacts(validateFacts({ staffUser, client: "chat" }, raw)!, [
      { "turma.professor": "Sem turma (sem professor)", "aluno.total": 2 },
    ]);
  };
  const model = scriptedChatModel([datasetStep(invalid, USAGE), datasetStep(valid, USAGE)]);
  const response = await memoryResponder({ createModel: () => model }, store)(
    systemAdminContext(),
    chatRequest({ question: QUESTION }),
  );
  const body = await response.text();
  assert.equal(reads, 1);
  assert.match(body, /Sem turma \(sem professor\)/u);
  assert.doesNotMatch(body, /unknown_axis/u);
  assert.equal(model.doStreamCalls.length, 3);
  assert.doesNotMatch(JSON.stringify(model.doStreamCalls[1]), /segredo/u);
  assert.equal(store.records.at(-1)?.toolCalls[0]?.input["reformulated"], true);
  assert.match(JSON.stringify(model.doStreamCalls[1]), /rematricula.alunos com campanha/u);
  assert.deepEqual(
    store.records.at(-1)?.toolCalls.map((call) => call.outcome),
    ["denied", "ok"],
  );
});

void it("ends a second structural rejection with the closed reason and no presentation step", async () => {
  const store = memoryChatStore();
  store.dataset = () => assert.fail("unexpected read");
  const input = { groupBy: ["turma.inexistente"], measures: ["aluno.total"] };
  const model = scriptedChatModel([datasetStep(input, USAGE), datasetStep(input, USAGE)]);
  const response = await memoryResponder({ createModel: () => model }, store)(
    systemAdminContext(),
    chatRequest({ question: QUESTION }),
  );
  const body = await response.text();
  assert.match(body, /Nesta consulta você pode agrupar por turma, professor, estágio/u);
  assert.doesNotMatch(body, /tipo de cobrança|mês|semestre_turma/u);
  assert.doesNotMatch(body, /turma\.professor|turma\.inexistente/u);
  assert.match(JSON.stringify(model.doStreamCalls[1]), /turma\.professor/u);
  assert.equal(model.doStreamCalls.length, 2);
  assert.equal(store.records.at(-1)?.toolCalls.length, 2);
});

void it("keeps personal filters and post-read overflow terminal", async () => {
  for (const personal of [false, true]) {
    const store = memoryChatStore();
    let reads = 0;
    store.dataset = () => {
      reads++;
      return Promise.resolve({ status: "invalid", code: "too_many_groups", message: "internal" });
    };
    const input = {
      groupBy: personal ? ["turma.inexistente"] : ["turma"],
      measures: ["parcela.previsto"],
      filters: personal ? [{ column: "pagador", operator: "eq", value: SYSTEM_ADMIN.id }] : [],
    };
    const model = scriptedChatModel([datasetStep(input, USAGE)]);
    const response = await memoryResponder({ createModel: () => model }, store)(
      systemAdminContext(),
      chatRequest({ question: QUESTION }),
    );
    assert.match(
      await response.text(),
      personal ? /unknown_axis/u : /500 grupos. Aplique um filtro/u,
    );
    assert.equal(reads, personal ? 0 : 1);
    assert.equal(model.doStreamCalls.length, 1);
  }
});

void it("offers one correction for each catalog limit, period and measure error", async () => {
  const base = { groupBy: [], measures: ["aluno.total"] };
  for (const input of [
    { ...base, limit: 501 },
    { ...base, groupBy: Array.from({ length: 7 }, () => "turma") },
    { ...base, period: { from: "2026-12", to: "2026-01" } },
    { ...base, facts: ["parcela"] },
    { ...base, measures: ["ticket"] },
  ]) {
    const store = memoryChatStore();
    store.dataset = () => assert.fail("unexpected read");
    const model = scriptedChatModel([datasetStep(input, USAGE), datasetStep(input, USAGE)]);
    const response = await memoryResponder({ createModel: () => model }, store)(
      systemAdminContext(),
      chatRequest({ question: QUESTION }),
    );
    assert.match(
      await response.text(),
      /group_limit|invalid_period|invalid_measure|measure_needs_axis/u,
    );
    assert.equal(model.doStreamCalls.length, 2);
    assert.equal(store.records.at(-1)?.modelRequests, 2);
  }
});

void it("corrects an unknown measure without explicit facts before the only read", async () => {
  const store = memoryChatStore();
  let reads = 0;
  store.dataset = async ({ staffUser }, raw) => {
    reads++;
    const { projectFacts, validateFacts } = await import("../../src/agent-data/index.js");
    return projectFacts(validateFacts({ staffUser, client: "chat" }, raw)!, [
      { "parcela.previsto": 100 },
    ]);
  };
  const model = scriptedChatModel(
    ["parcela.inexistente", "parcela.previsto"].map((measure) =>
      datasetStep({ groupBy: [], measures: [measure] }, USAGE),
    ),
  );
  const response = await memoryResponder({ createModel: () => model }, store)(
    systemAdminContext(),
    chatRequest({ question: QUESTION }),
  );
  assert.match(await response.text(), /"analysis"/u);
  assert.equal(reads, 1);
  assert.equal(model.doStreamCalls.length, 3);
  const prompt = JSON.stringify(model.doStreamCalls[1]);
  assert.match(prompt, /Medida/u);
  assert.doesNotMatch(prompt, /inexistente/u);
  assert.deepEqual(
    store.records.at(-1)?.toolCalls.map((call) => call.outcome),
    ["denied", "ok"],
  );
});

void it("corrects a malformed facts period once with the closed format and no hidden keys", async () => {
  const store = memoryChatStore();
  const period = { from: "2026-08", to: "2026-12" };
  let reads = 0;
  store.dataset = async ({ staffUser }, raw) => {
    reads++;
    const { projectFacts, validateFacts } = await import("../../src/agent-data/index.js");
    const request = validateFacts({ staffUser, client: "chat" }, raw)!;
    assert.deepEqual(request.period, period);
    return projectFacts(request, [{ "parcela.previsto": 100 }]);
  };
  const model = scriptedChatModel(
    ["período inventado", "agosto a dezembro de 2026"].map((value) =>
      datasetStep(
        { groupBy: [], measures: ["parcela.previsto"], period: value },
        { ...USAGE, key: "fatos" },
      ),
    ),
  );
  const response = await memoryResponder({ createModel: () => model }, store)(
    systemAdminContext(),
    chatRequest({ question: QUESTION }),
  );
  assert.match(await response.text(), /"analysis"/u);
  assert.equal(reads, 1);
  assert.equal(model.doStreamCalls.length, 3);
  const prompt = JSON.stringify(model.doStreamCalls[1]?.prompt);
  assert.match(prompt, /Reformule fatos.*Período inválido.*from.*AAAA-MM.*to.*AAAA-MM/u);
  assert.doesNotMatch(
    JSON.stringify(model.doStreamCalls),
    /saldo_vencido|alunos_por_idade|período inventado/u,
  );
  assert.deepEqual(
    store.records.at(-1)?.toolCalls.map((call) => call.outcome),
    ["denied", "ok"],
  );
});

void it("plans a scalar for one month and preserves the monthly series", async () => {
  for (const form of ["number", "line"]) {
    const store = memoryChatStore();
    const input = {
      groupBy: ["mes"],
      measures: ["chamada.presencas"],
      period: { from: "2026-11", to: "2026-11" },
      form,
    };
    const received: import("@lazuli/api").JsonValue[] = [];
    store.dataset = (_scope, raw) => {
      received.push(raw);
      return Promise.resolve({ status: "error" });
    };
    const model = scriptedChatModel([datasetStep(input, USAGE)]);
    const response = await memoryResponder({ createModel: () => model }, store)(
      systemAdminContext(),
      chatRequest({ question: QUESTION }),
    );
    await response.text();
    assert.deepEqual((received[0] as typeof input).groupBy, form === "number" ? [] : ["mes"]);
  }
});

void it("reviews aggregate values before publication and drops unsupported sentences", async () => {
  const store = memoryChatStore();
  store.dataset = async ({ staffUser }, raw) => {
    const { projectFacts, validateFacts } = await import("../../src/agent-data/index.js");
    return projectFacts(validateFacts({ staffUser, client: "chat" }, raw)!, [
      { "parcela.previsto": 365980 },
    ]);
  };
  const input = {
    groupBy: [],
    measures: ["parcela.previsto"],
    period: { from: "2026-11", to: "2026-11" },
  };
  const model = scriptedChatModel([
    datasetStep(input, USAGE),
    textStep(
      JSON.stringify({
        show: ["1"],
        text: "{{1:0:parcela.previsto|mil}}. Faltam R$ 987.654.",
      }),
      USAGE,
    ),
    textStep(
      JSON.stringify({
        show: ["1"],
        text: "{{1:0:parcela.previsto|mil}}. Faltam R$ 987.654.",
      }),
      USAGE,
    ),
  ]);
  const response = await memoryResponder({ createModel: () => model }, store)(
    systemAdminContext(),
    chatRequest({ question: "Qual a previsão de novembro?" }),
  );
  const body = await response.text();
  assert.equal(model.doStreamCalls.length, 3);
  assert.match(JSON.stringify(model.doStreamCalls[1]), /365980/u);
  assert.match(body, /366 mil/u);
  assert.doesNotMatch(body, /987\.654/u);
  assert.match(store.records.at(-1)!.text, /Previsto.*R\$ 366 mil\.$/u);
});

const financeCut = {
  groupBy: [],
  measures: ["parcela.previsto", "parcela.saldo"],
  period: { from: "2026-11", to: "2026-11" },
};
function reviewedStore(): ReturnType<typeof memoryChatStore> {
  const store = memoryChatStore();
  store.dataset = async ({ staffUser }, input) => {
    const { validateFacts, projectFacts } = await import("../../src/agent-data/index.js");
    const request = validateFacts({ staffUser, client: "chat" }, input)!;
    return projectFacts(request, [{ "parcela.previsto": 400, "parcela.saldo": 100 }]);
  };
  return store;
}

void it("reserves five requests for a structural correction, three reads and one publication", async () => {
  const { remainingReservation, stepEstimate } = await import("../../src/chat/budget.js");
  const store = reviewedStore();
  const model = scriptedChatModel([
    datasetStep({ ...financeCut, measures: ["unknown"] }, USAGE),
    ...["09", "10", "11"].map((month) =>
      datasetStep({ ...financeCut, period: { from: "2026-" + month, to: "2026-" + month } }, USAGE),
    ),
    textStep(
      JSON.stringify({
        show: ["2"],
        text: "{{diff(2:0:parcela.previsto,2:0:parcela.saldo)}}. {{share(2:0:parcela.saldo,2:0:parcela.previsto)}}.",
      }),
      USAGE,
    ),
  ]);
  const response = await memoryResponder({ createModel: () => model }, store)(
    systemAdminContext(),
    chatRequest({ question: QUESTION }),
  );
  const body = await response.text();
  assert.equal(model.doStreamCalls.length, 5);
  assert.ok(model.doStreamCalls.every((step) => step.providerOptions?.openai?.store === false));
  assert.equal(model.doStreamCalls.at(-1)?.tools, undefined);
  assert.match(body, /R\$ 300/u);
  assert.match(body, /25%/u);
  assert.equal(body.match(/data-catalog/gu)?.length, 1);
  const record = store.records.at(-1)!;
  assert.equal(record.toolCalls.filter((call) => call.outcome === "ok").length, 3);
  assert.equal(record.modelRequests, 5);
  assert.equal(remainingReservation(record.prices!, 0), 5 * stepEstimate(record.prices!));
  assert.equal(remainingReservation(record.prices!, 5), 0);
});

void it("keeps the last valid table and charges an interrupted review", async () => {
  const store = reviewedStore();
  const model = scriptedChatModel([datasetStep(financeCut, USAGE)]);
  const response = await memoryResponder({ createModel: () => model }, store)(
    systemAdminContext(),
    chatRequest({ question: QUESTION }),
  );
  const body = await response.text();
  assert.match(body, /Confira os dados/u);
  assert.match(body, /data-catalog/u);
  assert.doesNotMatch(body, /"type":"error"/u);
  assert.equal(store.records.at(-1)?.unknownSteps, 1);
});

void it("keeps the authorized aggregate, suppresses subsets and honors explicit replay", async () => {
  const { historyMessages } = await import("../../src/chat/history.js");
  const store = reviewedStore();
  const model = scriptedChatModel([
    datasetStep(financeCut, USAGE),
    textStep("{{1:0:parcela.saldo}}.", USAGE),
    ...[false, true].flatMap((repeat) => [
      datasetStep({ ...financeCut, measures: ["parcela.saldo"] }, USAGE),
      textStep(JSON.stringify({ show: ["1"], repeat, text: "{{1:0:parcela.saldo}}." }), USAGE),
    ]),
  ]);
  const respond = memoryResponder({ createModel: () => model }, store);
  const ask = async (): Promise<string> => {
    const response = await respond(systemAdminContext(), chatRequest({ question: QUESTION }));
    return response.text();
  };
  assert.match(await ask(), /data-catalog/u);
  const record = store.records.at(-1)!;
  assert.doesNotMatch(JSON.stringify(record.toolCalls), /evidence|400/u);
  const rows = [{ role: "ASSISTANT", text: messageText(record), toolCalls: record.toolCalls }];
  const history = historyMessages(rows, SYSTEM_ADMIN);
  assert.match(JSON.stringify(history), /400/u);
  const bounded = historyMessages(
    [...rows, { role: "USER", text: "á".repeat(2500) }],
    SYSTEM_ADMIN,
  );
  assert.deepEqual(bounded, history);
  assert.ok(
    Buffer.byteLength(
      bounded
        .map((message) => (typeof message.content === "string" ? message.content : ""))
        .join(""),
    ) <= 5000,
  );
  assert.deepEqual(historyMessages(rows, chatAccessFor(SYSTEM_ADMIN, "operations")), []);
  const start = store.startTurn;
  store.startTurn = async (turn) => {
    const state = await start(turn);
    return state && { ...state, history };
  };
  assert.doesNotMatch(await ask(), /data-catalog/u);
  assert.match(await ask(), /data-catalog/u);
});

void it("keeps person rows out of review and history across two fixture populations", async () => {
  const { historyMessages } = await import("../../src/chat/history.js");
  const copies = [];
  for (const name of ["Fixture A", "Fixture B"]) {
    const store = memoryChatStore();
    store.dataset = async ({ staffUser }, raw) => {
      const { validateFacts, projectFacts } = await import("../../src/agent-data/index.js");
      return projectFacts(
        validateFacts({ staffUser, client: "chat" }, raw)!,
        [0, 1].map((index) => ({
          professor: name + index,
          professor_id: name + index,
          "parcela.previsto": name === "Fixture A" ? 100 : 200 * index,
        })),
      );
    };
    const model = scriptedChatModel([
      datasetStep({ groupBy: ["professor"], measures: ["parcela.previsto"] }, USAGE),
      textStep("{{1:total:parcela.previsto}}.", USAGE),
    ]);
    const response = await memoryResponder({ createModel: () => model }, store)(
      systemAdminContext(),
      chatRequest({ question: QUESTION }),
    );
    const body = await response.text();
    assert.ok(body.includes(name));
    assert.match(body, /detalhes estão na tabela/u);
    const record = store.records.at(-1)!;
    const history = historyMessages(
      [{ role: "ASSISTANT", text: messageText(record), toolCalls: record.toolCalls }],
      SYSTEM_ADMIN,
    );
    const copy = JSON.stringify([model.doStreamCalls[1]?.prompt, history]);
    assert.match(copy, /withheld/u);
    assert.doesNotMatch(copy, /omitted[^0-9]*-\d/u);
    assert.match(copy, /200/u);
    assert.doesNotMatch(copy, /Fixture|professor_id/u);
    copies.push(copy);
  }
  assert.equal(copies[0], copies[1]);
});
const missingSemester = "Não encontrei esse semestre no calendário da escola.";
for (const [period, message] of [
  [{ semester: "último" }, missingSemester],
  [{ semester: "2025.1" }, missingSemester],
  [{ semester: "atual" }, missingSemester],
  [
    { semester: "2027.1", closedMonths: true },
    "Ainda não há meses completos encerrados nesse semestre.",
  ],
] as const) {
  for (const turn of [1, 2]) {
    void it(`explains unavailable semester ${period.semester} on turn ${turn} without retry`, async () => {
      const store = memoryChatStore();
      let calendars = 0;
      let reads = 0;
      store.readTool = async (read) =>
        read({
          period: {
            findFirst: ({ where }: { where: { name?: string } }) => {
              calendars++;
              return Promise.resolve(
                where.name === "2027.1"
                  ? {
                      name: where.name,
                      startDate: new Date("2027-02-09"),
                      endDate: new Date("2027-06-30"),
                    }
                  : null,
              );
            },
          },
        } as object as import("@lazuli/db").TransactionClient);
      store.dataset = async ({ staffUser }, raw) => {
        reads++;
        const { projectFacts, validateFacts } = await import("../../src/agent-data/index.js");
        return projectFacts(validateFacts({ staffUser, client: "chat" }, raw)!, [
          { "parcela.previsto": 100 },
        ]);
      };
      const input = { groupBy: [], measures: ["parcela.previsto"] };
      const model = scriptedChatModel([
        ...(turn === 2
          ? [datasetStep(input, USAGE), textStep("{{1:0:parcela.previsto}}.", USAGE)]
          : []),
        datasetStep({ ...input, period }, USAGE),
      ]);
      const respond = memoryResponder({ createModel: () => model }, store);
      const context = systemAdminContext();
      if (turn === 2) {
        const question = "Qual o valor previsto?";
        const first = await respond(context, chatRequest({ question }));
        assert.match(await first.text(), /"analysis"/u);
        const start = store.startTurn;
        store.startTurn = async (request) => {
          const state = await start(request);
          return state && { ...state, history: [{ role: "user", content: question }] };
        };
      }
      const response = await respond(
        context,
        chatRequest({
          question: "Valor previsto no semestre " + period.semester + "?",
          ...(turn === 2 ? { sessionId: MEMORY_SESSION_ID } : {}),
        }),
      );
      const body = await response.text();
      assert.equal(calendars, 1);
      assert.equal(reads, turn - 1);
      assert.equal(model.doStreamCalls.length, turn === 2 ? 3 : 1);
      assert.ok(body.includes(message), message);
      assert.doesNotMatch(body, /Período inválido|retire o período/u);
    });
  }
}

void it("reviews a ready-made aggregate with facts, remembers the selected cut and respects its year", async (test) => {
  const { receitaAnual } = await import("../../src/catalog/items/receita-anual.js");
  const { hostileCalls } = await import("../support/chat-test-support.js");
  const { historyMessages } = await import("../../src/chat/history.js");
  test.mock.method(receitaAnual, "run", () =>
    Promise.resolve({
      period: { kind: "none" },
      rows: [
        {
          ano: 2026,
          posicao: "2026-12-13",
          previsto: 460,
          recebido: 240,
          ate_hoje: 300,
          liquidado: 210,
        },
      ],
    }),
  );
  const store = reviewedStore();
  const annual = (ano: string): ReturnType<typeof hostileCalls> =>
    hostileCalls([{ key: "receita_anual", input: { filters: { ano } } }]);
  const write = textStep(JSON.stringify({ show: ["1"], text: "{{1:0:recebido}}." }), USAGE);
  const model = scriptedChatModel([
    annual("2026"),
    datasetStep(financeCut, USAGE),
    write,
    annual("2026"),
    write,
    annual("2025"),
    write,
  ]);
  const ask = memoryResponder({ createModel: () => model }, store);
  const send = async (): Promise<string> => {
    const response = await ask(systemAdminContext(), chatRequest({ question: QUESTION }));
    return response.text();
  };
  const body = await send();
  assert.match(body, /data-blocks/u);
  assert.equal(body.match(/data-catalog/gu)?.length, 1);
  assert.doesNotMatch(body, /9\.999/u);
  const prompt = JSON.stringify(model.doStreamCalls[2]);
  assert.match(prompt, /240/u);
  assert.match(prompt, /400/u);
  assert.match(prompt, /rematrícula/u);
  assert.doesNotMatch(prompt, /Administradora do Sistema de Teste/u);
  const record = store.records[0]!;
  assert.match(record.text, /2026.*R\$ 240\.$/u);
  const history = historyMessages(
    [{ role: "ASSISTANT", text: messageText(record), toolCalls: record.toolCalls }],
    SYSTEM_ADMIN,
  );
  assert.match(JSON.stringify(history), /receita_anual/u);
  const start = store.startTurn;
  store.startTurn = async (turn) => {
    const state = await start(turn);
    return state && { ...state, history };
  };
  assert.doesNotMatch(await send(), /data-catalog/u);
  assert.match(await send(), /data-catalog/u);
});

void it("invalidates six summaries even after the originating query has left history", async () => {
  const { historyMessages } = await import("../../src/chat/history.js");
  const summaries = Array.from({ length: 6 }, () => [
    { role: "ASSISTANT", text: "Previsto R$ 789." },
    { role: "USER", text: "Resumo" },
  ]).flat();
  const access = chatAccessFor(SYSTEM_ADMIN, "operations");
  assert.deepEqual(historyMessages(summaries, access), []);
  const rows = summaries.map((row) => ({
    ...row,
    session: { role: SYSTEM_ADMIN.role, simulatedProfile: "dev" },
  }));
  assert.deepEqual(historyMessages(rows, access), []);
  assert.equal(historyMessages(rows, SYSTEM_ADMIN).length, 12);
  assert.deepEqual(historyMessages(rows, chatAccessFor(SYSTEM_ADMIN, "admin")), []);
});

void it("delivers all 500 groups or requests refinement before sending the review", async () => {
  for (const size of [1, 200]) {
    const store = memoryChatStore();
    store.dataset = async ({ staffUser }, raw) => {
      const { projectFacts, validateFacts } = await import("../../src/agent-data/index.js");
      const request = validateFacts({ staffUser, client: "chat" }, raw)!;
      return projectFacts(
        request,
        Array.from({ length: 500 }, (_entry, index) => ({
          estagio: "Etapa " + String(index).padStart(size, "0"),
          "parcela.previsto": index + 1,
        })),
      );
    };
    const model = scriptedChatModel([
      datasetStep({ groupBy: ["estagio"], measures: ["parcela.previsto"] }, USAGE),
      textStep("{{abertura:dados}}.", USAGE),
    ]);
    const response = await memoryResponder({ createModel: () => model }, store)(
      systemAdminContext(),
      chatRequest({ question: QUESTION }),
    );
    const body = await response.text();
    if (size === 1) {
      assert.equal(model.doStreamCalls.length, 2);
      assert.match(JSON.stringify(model.doStreamCalls[1]?.prompt), /500/u);
    } else {
      assert.equal(model.doStreamCalls.length, 1);
      assert.match(body, /menos grupos/u);
    }
  }
});

void it("distingue falta de registros de consulta indisponível e orienta a projeção por vencimento", async () => {
  const store = memoryChatStore();
  store.dataset = async ({ staffUser }, input) => {
    const { validateFacts, projectFacts } = await import("../../src/agent-data/index.js");
    return projectFacts(validateFacts({ staffUser, client: "chat" }, input)!, []);
  };
  const model = scriptedChatModel([
    datasetStep(
      { groupBy: ["faixa_etaria"], measures: ["chamada.frequencia"], form: "bars" },
      USAGE,
    ),
    textStep(JSON.stringify({ text: "Ainda não tenho esse recorte.", show: [] }), USAGE),
  ]);
  const response = await memoryResponder({ createModel: () => model }, store)(
    systemAdminContext(),
    chatRequest({ question: "Mostre a frequência por faixa etária em gráfico." }),
  );
  const body = await response.text();
  assert.match(body, /Não encontrei registros nesse recorte/u);
  assert.doesNotMatch(body, /Ainda não tenho esse recorte/u);
  assert.match(instructions(SYSTEM_ADMIN), /projeção.*parcela\.previsto.*vencimento/u);
  assert.doesNotMatch(
    instructions(chatAccessFor(SYSTEM_ADMIN, "operations")),
    /parcela\.previsto/u,
  );
});

void it("informa lacunas de cobertura na revisão e no texto mesmo sem visual", async () => {
  const store = memoryChatStore();
  store.dataset = async ({ staffUser }, input) => {
    const { validateFacts, projectFacts } = await import("../../src/agent-data/index.js");
    const request = validateFacts({ staffUser, client: "chat" }, input)!;
    const result = projectFacts({ ...request, excludedStudents: 2 }, [{ "matricula.ativos": 20 }]);
    if (result.status === "ok" && result.analysis)
      result.analysis.coverage = { unavailable: ["Grupo"], restricted: [], filtered: [] };
    return result;
  };
  const model = scriptedChatModel([
    datasetStep({ groupBy: [], measures: ["matricula.ativos"] }, USAGE),
    textStep(JSON.stringify({ text: "{{abertura:resumo}}.", show: [] }), USAGE),
  ]);
  const response = await memoryResponder({ createModel: () => model }, store)(
    systemAdminContext(),
    chatRequest({ question: "E os vínculos ativos?" }),
  );
  const body = await response.text();
  assert.match(JSON.stringify(model.doStreamCalls[1]), /excludedStudents/u);
  assert.match(body, /cobertura é parcial/u);
  assert.match(body, /alunos fora da contagem/u);
});
void it("oferece um recorte autorizado e usa a definição da medida antes da oferta", async () => {
  const store = reviewedStore();
  const model = scriptedChatModel([
    datasetStep(financeCut, USAGE),
    textStep(
      JSON.stringify({
        text: "{{abertura:dados}} {{1:0:parcela.previsto}}.",
        show: ["1"],
        note: "parcela.previsto",
        offer: "mes-anterior",
      }),
      USAGE,
    ),
  ]);
  const response = await memoryResponder({ createModel: () => model }, store)(
    systemAdminContext(),
    chatRequest({ question: QUESTION }),
  );
  await response.text();
  const record = store.records.at(-1)!;
  assert.match(record.text, /Aqui estão os dados.*R\$ 400.*vencimento.*\?$/su);
  assert.match(JSON.stringify(model.doStreamCalls[1]), /mes-anterior/u);
  assert.match(JSON.stringify(record.memory), /2026-10/u);
  assert.doesNotMatch(JSON.stringify(record.toolCalls), /2026-10/u);
});
