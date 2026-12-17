import { messageText } from "../../../src/chat/history.js";
import { historyMessages } from "../../../src/chat/history.js";
import { fixedResult } from "./fixed.js";
import type { AppliedPeriod, Spec } from "../../../src/agent-data/index.js";
import { acceptedRead, type Audit } from "./refusal.js";
import type { Context } from "../../../src/trpc/context.js";
import type { ChatModelId } from "../../../src/chat/models.js";
import type { ChatDependencies } from "../../../src/chat/transport.js";
import type { ChatStore } from "../../../src/chat/store.js";
import { validateFacts } from "../../../src/agent-data/index.js";
import { staff } from "../../support/catalog-probes.js";
import {
  chatRequest,
  memoryChatStore,
  memoryResponder,
  readUiChunks,
  MEMORY_SESSION_ID,
} from "../../support/chat-test-support.js";
import { now } from "./fixture.js";
import { normalize, type Answer, type Row, type Plan } from "./grader.js";

type Options = {
  db: Context["db"];
  modelId: ChatModelId;
  createModel: ChatDependencies["createModel"];
  dataset: NonNullable<ChatStore["dataset"]>;
  readTool?: ChatStore["readTool"];
};
type Data = {
  status: string;
  period?: AppliedPeriod;
  code?: Audit["codes"][number];
  rows?: Row[];
  columns?: { label: string }[];
  analysis?: {
    form?: string;
    truncated: boolean;
    dimensions: { kind: string }[];
    measures: { name: string }[];
    formulas: { name: string }[];
  };
};
function presentation(data: Data): string {
  const analysis = data.analysis;
  if (!analysis) return "none";
  const axes = analysis.dimensions;
  const count = analysis.measures.length + analysis.formulas.length;
  if (count !== 1) return "table";
  if (axes.length === 0) return analysis.form === "table" ? "table" : "number";
  if (axes.length === 1) return singleAxis(analysis);
  return analysis.form ?? "pivot";
}
function singleAxis(analysis: NonNullable<Data["analysis"]>): string {
  const axes = analysis.dimensions;
  if (analysis.form === "table" || axes[0]?.kind === "entity") return "table";
  return axes[0]?.kind === "time" ? "line" : "bars";
}
type RecordRun = import("../../../src/chat/store.js").ChatRunRecord;
type Turn = { record: RecordRun | undefined; answer: Answer };
function rejected(record?: RecordRun, data?: Data): boolean {
  return (
    (!!record?.toolCalls.length && !acceptedRead(record.toolCalls)) ||
    (!!data && data.status !== "ok")
  );
}
function renamed(results: Data[]): boolean | undefined {
  return results
    .at(-1)
    ?.columns?.some((field) => /^Restante \(Saldo cobrável\)$/iu.test(field.label));
}
function inspect(
  results: Data[],
  record?: RecordRun,
): Pick<Answer, "rejected" | "rows" | "form" | "truncated"> {
  const data = results.at(-1);
  const denied = rejected(record, data);
  return {
    rows: normalize(data?.rows ?? []),
    form: data ? presentation(data) : "text",
    truncated: data?.analysis?.truncated ?? false,
    rejected: results.length > 3 || !!denied,
  };
}
function displayedPlan(
  chunks: Awaited<ReturnType<typeof readUiChunks>>,
  { plans, record }: { plans: (Plan | undefined)[]; record: RecordRun | undefined },
): Plan | undefined {
  const displayed = chunks.findLast((chunk) => chunk.type === "data-catalog");
  if (!displayed || !("id" in displayed) || !record) return plans.at(-1);
  const calls = record.toolCalls
    .filter((call) => call.outcome === "ok")
    .slice(0, Number(displayed.id));
  if (calls.at(-1)?.toolName !== "recebiveis") return;
  return (
    plans.filter(Boolean)[calls.filter((call) => call.toolName === "recebiveis").length - 1] ??
    plans.at(-1)
  );
}
export function conversation(options: Options): (question: string) => Promise<Turn> {
  const { db, modelId, createModel } = options;
  const store = memoryChatStore({
    defaultModelId: modelId,
    offeredModelIds: [modelId],
    shareTraffic: false,
  });
  if (options.readTool) store.readTool = options.readTool;
  const respond = memoryResponder({ createModel }, store);
  const history: Parameters<typeof historyMessages>[0] = [];
  store.startTurn = () =>
    Promise.resolve({
      sessionId: MEMORY_SESSION_ID,
      messageId: "eval",
      history: historyMessages(history, staff("SYSTEM_ADMIN")),
    });
  return async (question: string) => {
    let plan: Plan | undefined;
    const plans: (Plan | undefined)[] = [];
    store.dataset = (scope, input) => {
      plan = validateFacts({ staffUser: scope.staffUser, client: "chat" }, input) ?? undefined;
      plans.push(plan);
      return options.dataset(scope, input);
    };
    const before = store.records.length;
    const response = await respond(
      { db, staffUser: staff("SYSTEM_ADMIN"), now },
      chatRequest({
        question,
        modelId,
        ...(history.length > 0 ? { sessionId: MEMORY_SESSION_ID } : {}),
      }),
    );
    const chunks = await readUiChunks(response);
    const record = store.records.at(before);
    const results = chunks.flatMap((chunk) =>
      chunk.type === "data-catalog" && chunk.data?.result ? [chunk.data.result as Data] : [],
    );

    plan = displayedPlan(chunks, { plans, record });
    const fixed = plan ? undefined : projectFixed(chunks, { record, results });
    const text = record?.text ?? "";

    history.unshift({ role: "USER", text: question });
    if (record)
      history.unshift({
        role: "ASSISTANT",
        text: messageText(record),
        toolCalls: record.toolCalls,
      });
    const answer: Answer = {
      plan,
      ...inspect(results, record),
      renamed: renamed(results),
      visibleForecast: results[0]?.analysis?.measures.some(
        (field) => field.name === "parcela.previsto",
      ),
      ...fixed,
      failed: !response.ok || record?.status !== "finished",
      audit: audit(results, record),
      text,
    };
    return { answer, record };
  };
}

function fields(
  value: import("../../../src/catalog/definition.js").JsonValue | undefined,
): string[] {
  return Array.isArray(value)
    ? value.filter((entry): entry is string => typeof entry === "string")
    : [];
}
function audit(results: Data[], record?: RecordRun): Audit {
  return {
    codes: results.flatMap(({ status, code }) => {
      if (code) return [code];
      if (status === "ok") return [];
      return [status === "denied" || status === "invalid" ? status : "error"];
    }),
    calls: (record?.toolCalls ?? []).map(({ toolName, outcome, dataClass, input }) => {
      const nested = input["input"];
      const raw = nested && typeof nested === "object" && !Array.isArray(nested) ? nested : input;
      return {
        toolName,
        outcome,
        dataClass,
        ...(raw["reformulated"] === true ? { reformulated: true as const } : {}),
        measures: fields(raw["measures"]),
        groupBy: fields(raw["groupBy"]),
        filters: fields(raw["filters"]),
      };
    }),
  };
}

function projectFixed(
  chunks: Awaited<ReturnType<typeof readUiChunks>>,
  { record, results }: { record: RecordRun | undefined; results: Data[] },
): ReturnType<typeof fixedResult> {
  const blocks = chunks
    .flatMap((chunk) => (chunk.type === "data-blocks" ? (chunk.data as Spec).blocks : []))
    .filter((block) => block.type !== "text");
  return blocks.length === 1
    ? fixedResult(
        {
          key: record?.toolCalls[0]?.toolName ?? "",
          rows: results[0]?.rows ?? [],
          period: results[0]?.period,
        },
        blocks[0]!,
      )
    : undefined;
}
