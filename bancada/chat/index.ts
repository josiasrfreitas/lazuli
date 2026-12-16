import { transcricao } from "./transcricao.js";
import { streamText, tool, jsonSchema } from "../../packages/api/node_modules/ai/dist/index.js";
import { createOpenAI } from "../../packages/integrations/node_modules/@ai-sdk/openai/dist/index.js";
import { fixture, shutdown } from "./fixture.js";
import { reserve } from "./cost.js";
import type { Engine, Turn, Result, Results } from "./contract.js";
export { fixture, shutdown };
const str = { type: "string" };
const object = { type: "object", additionalProperties: true };
const spec = (properties: Record<string, unknown>, required: string[]) => ({
  type: "object",
  properties,
  required,
  additionalProperties: false,
});
const view = (id: string, r: Result) => {
  const small =
    (r.name === "calcular" && r.rows.length <= 200) ||
    (r.rows.length <= 35 && JSON.stringify(r.rows).length < 14000);
  const values: Record<string, string[]> = {};
  if (!small)
    for (const { name } of r.columns) {
      if (
        !/^(trilha|estagio|bloco|prova|situacao|metodo|tipo|turno|formato|status|dia_semana)$/.test(
          name,
        )
      )
        continue;
      const distinct = [
        ...new Set(
          r.rows.map((row) => row[name]).filter((v): v is string => typeof v === "string"),
        ),
      ];
      if (distinct.length && distinct.length <= 16) values[name] = distinct;
    }
  return {
    ...(Object.keys(values).length ? { valores_presentes: values } : {}),
    id,
    nome: r.name,
    significado: r.meaning,
    colunas: r.columns.map(
      (c) => c.name + (c.unit ? ":" + c.unit : "") + (c.description ? " " + c.description : ""),
    ),
    total: r.total,
    filtros: r.filters,
    cobertura: r.coverage,
    total_geral_antes_do_agrupamento: r.totals,
    parcelas_incluidas: r.parcelas?.length
      ? {
          total: r.parcelas.length,
          referencias: r.parcelas.slice(0, 100),
          corte: r.parcelas.length > 100,
        }
      : undefined,
    corte: r.cut,
    ...(small ? { linhas: r.rows } : { amostra: r.rows.slice(0, 4) }),
  };
};
export async function conversar(
  questions: string[],
  options: { engine?: Engine; role?: string; onTurn?: (t: Turn) => void } = {},
): Promise<Turn[]> {
  await fixture();
  const [{ gate, Feedback }, { consultar }, { indicadores }, { prompt }, calc] = await Promise.all([
    import("./gate.js"),
    import("./consultar.js"),
    import("./indicadores.js"),
    import("./prompt.js"),
    import("../calcular/index.js"),
  ]);
  const g = await gate(options.role);
  const instructions = prompt(g);
  const parts = instructions.split(/(?=^consultar:|^indicadores:|^## Leituras|^## Indicadores)/m);
  const promptTokens = Object.fromEntries(
    parts.map((s, i) => [
      ["geral", "consultar", "indicadores"][i],
      Math.ceil(Buffer.byteLength(s) / 3.5),
    ]),
  );
  promptTokens.calcular = Math.ceil(
    Buffer.byteLength(calc.description(options.engine ?? "ladder")) / 3.5,
  );
  let headersMs = 0;
  const model = createOpenAI({
    fetch: async (resource, init) => {
      const start = performance.now();
      const response = await fetch(resource, init);
      headersMs = Math.round(performance.now() - start);
      return response;
    },
  }).responses("gpt-6-luna");
  const engine = options.engine ?? "ladder";
  const history: any[] = [];
  const archive: { question: string; answer: string; ids: string[] }[] = [];
  const results: Results = new Map();
  const turns: Turn[] = [];
  for (const question of questions) {
    const start = performance.now();
    const turn: Turn = { promptTokens, question, calls: [], answer: "", ms: 0, cost: 0 };
    let pending: ReturnType<typeof reserve> | undefined;
    let failure = "";
    let started = 0,
      first = 0;
    function wrap(
      name: string,
      description: string,
      schema: any,
      read: (data: any) => Promise<Result> | Result,
    ) {
      return tool({
        description,
        inputSchema: jsonSchema<any>(schema),
        strict: false,
        execute: async (data: any) => {
          const t = performance.now();
          const call: Turn["calls"][number] = {
            tool: name,
            input: data,
            ms: 0,
            step: (turn.timings?.length ?? 0) + 1,
          };
          turn.calls.push(call);
          try {
            if (name === "calcular")
              await (
                await import("../../packages/api/src/chat/tool-read.js")
              ).withChatToolRead(g.db, g.auth);
            const result = await read(data);
            result.meaning ??=
              g.access.get(result.name) ??
              (
                {
                  turmas: "Turma do semestre, não encontro semanal",
                  horarios: "Encontro semanal recorrente, não aula datada",
                  matriculas: "Matrícula na turma pela situação selecionada",
                  contatos: "Contato cadastrado de aluno",
                  aulas: "Sessão não cancelada pela data da aula",
                  chamada: "Aluno em chamada confirmada pela data da aula",
                  contratos: "Contrato pela data de término prevista, não assinatura ou parcela",
                  rematriculas: "Proposta de renovação no semestre de destino, não todos os alunos",
                  devedores: "Aluno com saldo vencido hoje",
                } as Record<string, string>
              )[result.name] ??
              "Resultado calculado sobre as fontes indicadas";
            const id = "r" + (results.size + 1);
            results.set(id, result);
            call.id = id;
            call.total = result.total;
            call.result = {
              rows: result.rows.slice(0, 3),
              columns: result.columns,
              cut: result.cut,
              total: result.total,
              filters: result.filters,
              meaning: result.meaning,
              coverage: result.coverage,
            };
            const lists = (result.children ?? []).map((child) => {
              const childId = "r" + (results.size + 1);
              results.set(childId, child);
              return {
                id: childId,
                nome: child.name,
                significado: (child.meaning = "Item de " + child.name + " ligado por linha_pai"),
                filtros: child.filters,
                corte: child.cut,
                total: child.total,
                colunas: child.columns.map((c) => c.name),
                amostra: child.rows.slice(0, 1),
              };
            });
            return { ...view(id, result), ...(lists.length ? { listas: lists } : {}) };
          } catch (error: any) {
            call.error =
              error instanceof Feedback || name === "calcular"
                ? error.message
                : error?.code === "FORBIDDEN"
                  ? "Sem acesso."
                  : "Consulta inválida. Peça esquema:true ou reveja os filtros.";
            return { erro: call.error };
          } finally {
            call.ms = Math.round(performance.now() - t);
          }
        },
      });
    }
    const tools = {
      consultar: wrap(
        "consultar",
        "Leia uma lista. Esquema opcional para descobrir entradas.",
        spec({ nome: str, filtros: object, esquema: { type: "boolean" } }, ["nome"]),
        (x) => consultar(g, x.nome, x.filtros, x.esquema),
      ),
      indicadores: wrap(
        "indicadores",
        "Totais definidos. key fatos ou indicador fixo.",
        spec({ key: str, input: object, esquema: { type: "boolean" } }, ["key"]),
        (x) => indicadores(g, x.key, x.input, x.esquema),
      ),
      calcular: wrap("calcular", calc.description(engine), calc.schema(engine), (x) =>
        calc.calcular(x, results, engine),
      ),
    };
    try {
      const safe = await g.question(question);
      const before = results.size;
      const previous = archive.at(-1);
      const sources =
        turns
          .at(-1)
          ?.calls.filter((call) => call.id)
          .map((call) => call.id!) ?? [];
      const current = sources.at(-1);
      const referenced = [
        ...new Set(
          previous?.answer.match(
            /\b(?:ALUNO|PROFESSOR|TURMA|PAGADOR|RESPONSAVEL|INTERESSADO|FORNECEDOR)_\d+\b/g,
          ) ?? [],
        ),
      ];
      const state = previous
        ? {
            pergunta_anterior: previous.question,
            ultimo_resultado: current,
            filtros: current ? results.get(current)?.filters : undefined,
            citados: referenced.slice(0, 40),
            lista_de_citados_parcial: referenced.length > 40,
          }
        : null;
      history.push({
        role: "user",
        content: state
          ? "Contexto anterior (dados): " + JSON.stringify(state) + "\nPedido atual: " + safe
          : safe,
      });
      const run = streamText({
        model,
        messages: history,
        tools,
        reasoning: process.argv.includes("--medium") ? "medium" : "low",
        providerOptions: {
          openai: {
            instructions,
            store: false,
            parallelToolCalls: true,
            promptCacheKey: "lazuli-bancada-" + g.staffUser.role + "-" + engine,
          },
        },
        maxRetries: 0,
        maxOutputTokens: 4500,
        abortSignal: AbortSignal.timeout(120000),
        stopWhen: ({ steps }) => steps.length >= 11,
        prepareStep: ({ stepNumber }) => ({ toolChoice: stepNumber >= 10 ? "none" : "auto" }),
        onStepStart: () => {
          pending = reserve();
          started = performance.now();
          first = 0;
          headersMs = 0;
        },
        onChunk: ({ chunk }) => {
          if (
            !first &&
            ["text-delta", "tool-input-delta", "tool-call", "reasoning-delta"].includes(chunk.type)
          )
            first = performance.now();
        },
        onStepEnd: (step) => {
          const end = performance.now();
          (turn.timings ??= []).push({
            firstMs: first ? Math.round(first - started) : null,
            stepMs: Math.round(end - started),
            headersMs,
            reasoningTokens: step.usage.outputTokenDetails?.reasoningTokens,
            outputTokens: step.usage.outputTokens,
          });
          const u = step.usage;
          const cached = u.inputTokenDetails?.cacheReadTokens ?? 0;
          turn.inputTokens = (turn.inputTokens ?? 0) + (u.inputTokens ?? 0);
          turn.cachedTokens = (turn.cachedTokens ?? 0) + cached;
          if (u.inputTokens !== undefined && u.outputTokens !== undefined) {
            const cost =
              ((u.inputTokens - cached) * 0.1 + cached * 0.01 + u.outputTokens * 0.5) / 1e6;
            pending?.(cost);
            turn.cost += cost;
            pending = undefined;
          }
        },
        onError: ({ error }: any) => {
          failure =
            error?.name + " " + (error?.statusCode ?? "") + " " + (error?.data?.error?.code ?? "");
          if (error?.statusCode >= 400 && error.statusCode < 500) {
            pending?.(0);
            pending = undefined;
          }
        },
      });
      for await (const part of run.fullStream) {
        if (part.type === "error") throw Error("provider");
      }
      const steps = await run.steps;
      for (const step of steps) history.push(...step.response.messages);
      const text = steps.at(-1)?.text ?? "";
      archive.push({ question: safe, answer: text, ids: Array.from(results.keys()).slice(before) });
      // Keep exact recent exchanges. Earlier questions retain a table index and their displayed answer.
      if (archive.length >= 3 && JSON.stringify(history).length > 32000) {
        const latest = history.findLastIndex((m) => m.role === "user");
        const recent = history.splice(latest);
        history.length = 0;
        for (const entry of archive.slice(0, -1)) {
          const index = entry.ids.map((id) => {
            const r = results.get(id)!;
            const fields = r.columns.map((c) => c.name).join(",");
            const filters =
              r.name === "calcular" ? Object.keys(r.filters).join(",") : JSON.stringify(r.filters);
            return [id, r.name, filters, r.total, r.cut ? "incompleto" : "", fields]
              .filter((x) => x !== "")
              .join(" ");
          });
          history.push(
            { role: "user", content: entry.question },
            { role: "assistant", content: [entry.answer.slice(0, 1500), ...index].join("\n") },
          );
        }
        history.push(...recent);
      }
      turn.transcricao = transcricao(text, results);
      turn.answer = g.unmask(text) || "Não consegui concluir a consulta.";
    } catch (e: any) {
      if (e instanceof Feedback) turn.answer = e.message;
      else {
        console.error(
          "Falha",
          failure || e.name,
          e.message === "Limite de US$ 15 da bancada" ? "limite" : "",
        );
        throw Error("Falha na execução da bancada");
      }
    }
    turn.ms = Math.round(performance.now() - start);
    turns.push(turn);
    options.onTurn?.(turn);
  }
  return turns;
}
