import assert from "node:assert/strict";
import { it } from "node:test";
import { db } from "@lazuli/db";
import {
  day,
  field,
  label,
  person,
  teacher,
  type Source,
} from "../../src/assistant/sources/contract.js";
import { createRegistry } from "../../src/assistant/sources/registry.js";
import { readSource, sources } from "../../src/assistant/sources/index.js";
import { compareRead } from "./replay.js";

import {
  cleanInstallmentsTestData,
  createInstallmentOrder,
} from "../support/finance-installments-test-support.js";

const now = new Date("2026-12-14T15:00:00Z");
const actor = { id: "fixture", role: "ADMIN", client: "chat" } as const;
const paths = new Set(sources.flatMap((source) => source.paths));
const session = {
  db,
  now,
  requestId: "example",
  references: {
    stages: new Map<string, string>(),
    token: () => {
      throw new Error("Unexpected reference");
    },
    document: () => null,
    personIds: () => [],
    personRef: () => null,
    matchesName: () => false,
  },
  authorize: () => Promise.resolve({ actor, paths }),
};

const extra: Source = {
  key: "lista_exemplo",
  subject: "exemplos",
  meaning: "Um evento por dia.",
  example: "tipo=A",
  date: { basis: "event", meaning: "Dia do evento", column: "inicio" },
  paths: ["classes.list"],
  capabilities: [],
  columns: { inicio: field("Início", day), tipo: field("Tipo", label) },
  async query({ tx }) {
    const [state] = await tx.$queryRaw<
      { readonly: string; isolation: string }[]
    >`SELECT current_setting('transaction_read_only') AS readonly,current_setting('transaction_isolation') AS isolation`;
    if (state?.readonly !== "on" || state.isolation !== "repeatable read")
      throw new Error("Unsafe transaction");
    return [
      { inicio: "2026-12-13", tipo: "A" },
      { inicio: "2026-12-14", tipo: "A" },
      { inicio: "2026-12-14", tipo: "B" },
    ];
  },
};

void it("adds a source by registering a definition and reads the declared event date in a read-only snapshot", async () => {
  const read = createRegistry([...sources, extra]);
  const filters = { de: "2026-12-14", ate: "2026-12-14", tipo: "a" };
  const reply = await read(session, { nome: extra.key, filtros: filters });
  assert.deepEqual(reply, {
    status: "ok",
    result: {
      name: "lista_exemplo",
      meaning: "Um evento por dia.",
      rows: [{ inicio: "2026-12-14", tipo: "A" }],
      columns: [
        { name: "inicio", type: "date" },
        { name: "tipo", type: "text" },
      ],
      total: 1,
      cut: false,
      filters: { ...filters, tipo: "A" },
    },
  });
});

void it("records a read failure once without exposing database errors, filter values or input text", async () => {
  const reports: object[] = [];
  const read = createRegistry(
    [
      {
        ...extra,
        query: () => Promise.reject(Object.assign(new Error("private"), { code: "P2024" })),
      },
    ],
    (event) => reports.push(event),
  );
  const result = await read(session, { nome: extra.key, filtros: { tipo: "private" } });
  assert.deepEqual(result, {
    status: "error",
    message: "Consulta inválida. Peça esquema:true ou reveja os filtros.",
  });
  assert.equal(reports.length, 1);
  assert.deepEqual(reports, [
    {
      source: "lista_exemplo",
      request_id: "example",
      error_code: "P2024",
      duration_ms: assertDuration(reports[0]),
    },
  ]);
});
function assertDuration(event: object | undefined): number {
  assert.ok(
    event &&
      "duration_ms" in event &&
      typeof event.duration_ms === "number" &&
      event.duration_ms >= 0,
  );
  return event.duration_ms;
}

void it("refuses restricted profiles and missing query paths before schema discovery", async () => {
  const reports: string[] = [];
  const read = createRegistry(sources, (event) => reports.push(event.error_code));
  const request = { nome: "lista_parcelas", esquema: true };
  for (const role of ["SECRETARY", "TEACHER"] as const) {
    const reply = await read(
      { ...session, authorize: () => Promise.resolve({ actor: { ...actor, role }, paths }) },
      request,
    );
    assert.deepEqual(reply, { status: "feedback", message: "Sem acesso." });
  }
  const denied = await read(
    { ...session, authorize: () => Promise.resolve({ actor, paths: new Set<string>() }) },
    request,
  );
  assert.deepEqual(denied, { status: "feedback", message: "Sem acesso." });
  assert.deepEqual(reports, ["FORBIDDEN", "FORBIDDEN", "FORBIDDEN"]);
});

void it("rejects unknown filters before reading the source and never logs unknown names", async () => {
  const events: string[] = [];
  const read = createRegistry([extra], (event) => events.push(event.source));
  const invalid = await read(session, { nome: extra.key, filtros: { unknown: true } });
  assert.deepEqual(invalid, {
    status: "feedback",
    message: "Filtro não aplicado: unknown. Use de, ate ou igualdade em inicio, tipo",
  });
  const denied = await read(session, { nome: "private" });
  assert.deepEqual(denied, { status: "feedback", message: "Sem acesso." });
  assert.deepEqual(events, ["lista_exemplo", "unknown"]);
});

void it("matches the recorded source description byte for byte", async () => {
  const error =
    'Turma por início da turma ou semestre. Alunos e vagas hoje ou, para turmas futuras, no início. Use de e ate inclusivos ou igualdade em coluna. {"data":"d","mes":"t","turma":"t","semestre":"t","professor":"t","estagio":"t","trilha":"t","situacao":"t","capacidade":"n","alunos":"n","vagas":"n","tipo":"t","formato":"t","com_vaga":"b","dias_da_turma":"t"}';
  const replay = await compareRead(session, {
    call: { input: { nome: "lista_turmas", esquema: true }, error },
    expected: error,
  });
  assert.deepEqual(replay, { recorded: true, full: true });
});

void it("removes a restricted grouping axis before discovery, filtering and calculation", async () => {
  const read = createRegistry(
    [
      {
        ...extra,
        columns: { inicio: field("Início", day), professor: field("Professor", teacher) },
        query: () => Promise.resolve([{ inicio: "2026-12-14", professor: "PROFESSOR_001" }]),
      },
    ],
    () => {},
  );
  const restricted = {
    ...session,
    authorize: () => Promise.resolve({ actor: { ...actor, role: "SECRETARY" as const }, paths }),
  };
  const request = { nome: extra.key };
  const schema = await read(restricted, { ...request, esquema: true });
  assert.deepEqual(schema, {
    status: "feedback",
    message: 'Um evento por dia. Use de e ate inclusivos ou igualdade em coluna. {"inicio":"d"}',
  });
  const reply = await read(restricted, request);
  assert.equal(reply.status, "ok");
  assert.deepEqual(reply.result.rows, [{ inicio: "2026-12-14" }]);
  assert.deepEqual(reply.result.columns, [{ name: "inicio", type: "date" }]);
  const refused = await read(restricted, { ...request, filtros: { professor: "PROFESSOR_001" } });
  assert.deepEqual(refused, {
    status: "feedback",
    message: "Sem acesso.",
  });
});

void it("projects the authorized ledger in reais without exposing payer or beneficiary identities", async (context) => {
  context.after(cleanInstallmentsTestData);
  const date = "2026-04-10";
  const order = await createInstallmentOrder({
    dueDate: date,
    amountCents: 12345,
  });
  const tokens = new Map([
    [order.payerId, "PAGADOR_001"],
    [order.studentIds[0], "ALUNO_001"],
    [order.orderId, "REF_002"],
    [order.installmentIds[0], "REF_003"],
  ]);
  const references = {
    ...session.references,
    personRef: (value: string) => (value === "PAGADOR_001" ? value : null),
    personIds: (value: string) => (value === "PAGADOR_001" ? [order.payerId] : []),
    token: (id: string) => tokens.get(id) ?? "REF_004",
  };
  const response = await readSource(
    { ...session, references },
    { nome: "lista_parcelas", filtros: { de: date, ate: date, pagador: "PAGADOR_001" } },
  );
  assert.equal(response.status, "ok");
  assert.equal(response.result.total, 1);
  assert.deepEqual(response.result.rows[0], {
    data: date,
    mes: "2026-04",
    dia_semana: "sexta",
    vencimento: date,
    parcela: "REF_003",
    contrato: null,
    pedido: "REF_002",
    numero: 1,
    tipo: "TUITION",
    descricao: null,
    pagador: "PAGADOR_001",
    aluno: "ALUNO_001",
    beneficiarios: 1,
    original_reais: 123.45,
    liquido_reais: 123.45,
    desconto_reais: 0,
    pago_reais: 0,
    saldo_reais: 123.45,
    saldo_vencido_reais: 123.45,
    saldo_a_vencer_reais: 0,
    situacao: "OVERDUE",
    dias_atraso: 248,
    quitacao: null,
    em_aberto: true,
    vencida_em_aberto: true,
    grupo: "normal",
  });
});

void it("names a loose charge in the installment list", async (context) => {
  context.after(cleanInstallmentsTestData);
  const date = "2026-04-10";
  const order = await createInstallmentOrder({ dueDate: date, kind: "OTHER" });
  const references = { ...session.references, token: () => "REF_001", containsName: () => false };
  const read = async (): Promise<(string | number | boolean | null | undefined)[]> => {
    const reply = await readSource(
      { ...session, references },
      { nome: "lista_parcelas", filtros: { de: date, ate: date, tipo: "OTHER" } },
    );
    assert.equal(reply.status, "ok");
    return reply.result.rows.map((row) => row.descricao);
  };
  assert.deepEqual(await read(), ["Outra cobrança"]);
  await db.order.update({
    where: { id: order.orderId },
    data: { description: "Prova internacional" },
  });
  assert.deepEqual(await read(), ["Prova internacional"]);
});

void it("returns a complete zero for a valid installment status missing from the date range", async (context) => {
  context.after(cleanInstallmentsTestData);
  const dueDate = "2026-04-10";
  await createInstallmentOrder({ dueDate });
  const filtros = { de: dueDate, ate: dueDate, situacao: "WAIVED" };
  const references = { ...session.references, token: () => "REF_001" };
  const reply = await readSource({ ...session, references }, { nome: "lista_parcelas", filtros });
  assert.equal(reply.status, "ok");
  assert.deepEqual(reply.result.rows, []);
  assert.equal(reply.result.total, 0);
  assert.equal(reply.result.cut, false);
  assert.equal(reply.result.partial, undefined);
  assert.deepEqual(reply.result.filters, filtros);
});

void it("passes only exact authorized people to a source and still checks its returned rows", async () => {
  const token = "PROFESSOR_001";
  const privateId = "local-id";
  const context = {
    ...session,
    references: {
      ...session.references,
      personRef: (value: string) => (value === token ? token : null),
      personIds: (value: string) => (value === token ? [privateId] : []),
      matchesName: (value: string | number | boolean | null) => value === token,
    },
  };
  const seen: (readonly string[] | undefined)[] = [];
  const read = createRegistry([
    {
      ...extra,
      columns: { inicio: field("Início", day), professor: field("Professor", teacher) },
      query({ personIds }) {
        seen.push(personIds?.get("professor"));
        return Promise.resolve(
          [token, "PROFESSOR_002"].map((professor) => ({ inicio: "2026-12-14", professor })),
        );
      },
    },
  ]);
  const filters: Record<string, string>[] = [
    { professor: token },
    { campoNome: "professor", nomeContem: token },
    { professor: "fragment" },
  ];
  for (const filtros of filters) {
    const reply = await read(context, { nome: extra.key, filtros });
    assert.equal(reply.status, "ok");
    assert.deepEqual(reply.result.rows, [{ inicio: "2026-12-14", professor: token }]);
  }
  assert.deepEqual(seen, [[privateId], [privateId], undefined]);
});

void it("reports an absent person without disclosing a restricted column or another period", async () => {
  const token = "ALUNO_001";
  const context = {
    ...session,
    references: {
      ...session.references,
      personRef: (value: string) => (value === token ? token : null),
    },
    authorize: () => Promise.resolve({ actor: { ...actor, role: "SECRETARY" as const }, paths }),
  };
  const read = createRegistry([
    {
      ...extra,
      columns: {
        inicio: field("Início", day),
        aluno: field("Aluno", person),
        pagador: field("Pagador", person),
        professor: field("Professor", teacher),
      },
      query: () =>
        Promise.resolve([
          { inicio: "2026-12-13", aluno: null, pagador: token, professor: null },
          { inicio: "2026-12-14", aluno: null, pagador: null, professor: token },
        ]),
    },
  ]);
  for (const de of ["2026-12-14", "2026-12-15"]) {
    const reply = await read(context, { nome: extra.key, filtros: { aluno: token, de } });
    assert.equal(reply.status, "ok");
    assert.equal(reply.result.total, 0);
    assert.equal(
      reply.result.meaning,
      "Um evento por dia. ALUNO_001 não aparece neste assunto no período consultado.",
    );
  }
});

void it("reports distinct people only inside the selected period, omitting nulls", async () => {
  const read = createRegistry([
    {
      ...extra,
      columns: { inicio: field("Início", day), aluno: field("Aluno", person) },
      query: () =>
        Promise.resolve([
          { inicio: "2026-12-13", aluno: "ALUNO_002" },
          { inicio: "2026-12-14", aluno: "ALUNO_001" },
          { inicio: "2026-12-14", aluno: "ALUNO_001" },
          { inicio: "2026-12-14", aluno: null },
        ]),
    },
  ]);
  const reply = await read(session, { nome: extra.key, filtros: { de: "2026-12-14" } });
  assert.equal(reply.status, "ok");
  assert.equal(reply.result.total, 3);
  assert.match(reply.result.meaning ?? "", /aluno=1\./u);
});
