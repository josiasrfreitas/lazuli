import { remember, groupList } from "./group-memory.js";
import { personColumn, indexed, visibleRows } from "./columns.js";
import { contexto } from "./contexto.js";
import { transcricao } from "./transcricao.js";
import { streamText, tool, jsonSchema } from "../../packages/api/node_modules/ai/dist/index.js";
import { createOpenAI } from "../../packages/integrations/node_modules/@ai-sdk/openai/dist/index.js";
import { fixture, shutdown } from "./fixture.js";
import { MissingReference, checkRewrite } from "./entrega.js";
import { failTurn } from "./falha.js";
import { reserve, SpendingLimit } from "./cost.js";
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
  const core = r.name.startsWith("lista_");
  const rows = small ? r.rows : r.rows.slice(0, 4);
  const shown = core && r.columns.some((c) => !indexed(c.name)) ? visibleRows(rows) : rows;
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
    colunas: r.columns
      .filter((c) => !core || indexed(c.name))
      .map(
        (c) =>
          c.name +
          (c.type === "text" && personColumn(c.name) ? ":nome" : c.unit ? ":" + c.unit : "") +
          (c.description ? " " + c.description : ""),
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
    ...(small ? { linhas: shown } : { amostra: shown }),
  };
};
export async function conversar(
  questions: string[],
  options: {
    groupMemory?: boolean;
    engine?: Engine;
    role?: string;
    onTurn?: (t: Turn) => void;
  } = {},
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
  let requests: unknown[] = [];
  const model = createOpenAI({
    fetch: async (resource, init) => {
      const start = performance.now();
      if (typeof init?.body === "string") requests.push(JSON.parse(init.body));
      const response = await fetch(resource, init);
      headersMs = Math.round(performance.now() - start);
      return response;
    },
  }).responses("gpt-6-luna");
  const engine = options.engine ?? "ladder";
  let savedHistory: any[] = [];
  let savedArchive: { question: string; answer: string; ids: string[] }[] = [];
  let savedResults: Results = new Map();
  const turns: Turn[] = [];
  for (const question of questions) {
    const start = performance.now();
    // Publish only complete exchanges. A late tool completion stays in the discarded map.
    const history = savedHistory.slice();
    const archive = savedArchive.slice();
    const results = new Map(savedResults);
    requests = [];
    const turn: Turn = { requests, promptTokens, question, calls: [], answer: "", ms: 0, cost: 0 };
    let pending: ReturnType<typeof reserve> | undefined;
    let failure: unknown;
    let fatal: unknown;
    let phase = "pergunta";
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
            const reuse =
              options.groupMemory && name === "consultar" && /^r[1-9]\d*$/.test(data.nome);
            if (name === "calcular" || reuse)
              await (
                await import("../../packages/api/src/chat/tool-read.js")
              ).withChatToolRead(g.db, g.auth);
            if (reuse) {
              const saved = results.get(data.nome);
              if (!saved?.group) throw new Feedback("Grupo indisponível nesta conversa.");
              if (Object.keys(data.filtros ?? {}).length)
                throw new Feedback("Para filtrar este grupo, use calcular com o id.");
              call.id = data.nome;
              call.total = saved.total;
              const { linhas, amostra, ...schema } = view(data.nome, saved);
              return {
                ...schema,
                ...(data.esquema ? {} : { linhas, amostra }),
                leituras_brasilia: saved.group.readAt,
              };
            }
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
            if (options.groupMemory) remember(id, result, call, results);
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
              child.meaning = "Item de " + child.name + " ligado por linha_pai";
              if (result.group)
                child.group = {
                  ...result.group,
                  child: true,
                  unit: child.meaning,
                  history: {
                    ...result.group.history,
                    [childId]: child.name + " " + JSON.stringify(child.filters),
                  },
                };
              results.set(childId, child);
              return {
                id: childId,
                nome: child.name,
                significado: child.meaning,
                filtros: child.filters,
                corte: child.cut,
                total: child.total,
                colunas: child.columns.map((c) => c.name),
                amostra: child.rows.slice(0, 1),
              };
            });
            return {
              ...view(id, result),
              ...(result.group ? { leituras_brasilia: result.group.readAt } : {}),
              ...(lists.length ? { listas: lists } : {}),
            };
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
        calc.calcular(x, results, engine, g.groupMembers),
      ),
    };
    try {
      const safe = await g
        .question(question, savedArchive.at(-1)?.answer)
        .catch((error: unknown) => {
          if (!(error instanceof Feedback)) throw error;
          turn.answer = g.unmask(error.message);
          return undefined;
        });
      if (safe !== undefined) {
        phase = "modelo";
        const before = results.size;
        const groups = options.groupMemory ? groupList(results) : "";
        if (options.groupMemory)
          turn.promptTokens = {
            ...promptTokens,
            grupos: Math.ceil(Buffer.byteLength(groups) / 3.5),
          };
        const current = {
          role: "user",
          content: contexto(
            safe,
            archive,
            results,
            turns.filter((t) => !t.executionFailed),
          ),
        };
        history.push(groups ? { ...current, content: groups + current.content } : current);
        const questionIndex = history.length - 1;
        const deadline = AbortSignal.timeout(120000);
        const generate = async (correction?: string) => {
          const run = streamText({
            model,
            messages: correction ? [...history, { role: "user", content: correction }] : history,
            ...(correction ? {} : { tools }),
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
            abortSignal: deadline,
            stopWhen: ({ steps }) => steps.length >= (correction ? 1 : 11),
            prepareStep: ({ stepNumber }) => ({
              toolChoice: correction || stepNumber >= 10 ? "none" : "auto",
            }),
            onStepStart: () => {
              try {
                pending = reserve();
              } catch (error) {
                fatal = error;
                throw error;
              }
              started = performance.now();
              first = 0;
              headersMs = 0;
            },
            onChunk: ({ chunk }) => {
              if (
                !first &&
                ["text-delta", "tool-input-delta", "tool-call", "reasoning-delta"].includes(
                  chunk.type,
                )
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
              started = 0;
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
              failure = error;
              if (error?.statusCode >= 400 && error.statusCode < 500) {
                pending?.(0);
                pending = undefined;
              }
            },
          });
          for await (const part of run.fullStream) {
            if (part.type === "error") throw failure ?? part.error ?? Error("provider");
            if (part.type === "abort") throw deadline.reason ?? Error("Resposta interrompida.");
          }
          if (fatal || failure) throw fatal ?? failure;
          const steps = await run.steps;
          const text = steps.at(-1)?.text ?? "";
          if (!text.trim()) throw Error("Resposta vazia.");
          return { steps, text };
        };
        const firstDraft = await generate();
        phase = "entrega";
        for (const step of firstDraft.steps) history.push(...step.response.messages);
        let text = firstDraft.text;
        try {
          turn.answer = g.unmask(text);
        } catch (error) {
          if (!(error instanceof MissingReference)) throw error;
          phase = "rewrite";
          turn.referenceIssue = error.shape(g.ids);
          const ref = error.reference ? " " + error.reference : "";
          const rewrite = await generate(
            "A referência" +
              ref +
              " não existe para exibição. Reescreva só a resposta final com os dados já obtidos. Omita códigos internos. Use apenas referências de pessoas já fornecidas, sem adivinhar nomes ou identificadores.",
          );
          text = rewrite.text;
          checkRewrite(text, JSON.stringify(history.slice(0, -1)));
          phase = "entrega";
          turn.answer = g.unmask(text);
          // Keep the original tool exchanges, never the rejected draft or the repair instruction.
          history[history.length - 1] = { role: "assistant", content: text };
        }
        history[questionIndex] = current;
        archive.push({
          question: safe,
          answer: text,
          ids: Array.from(results.keys()).slice(before),
        });
        // Keep exact recent exchanges. Earlier questions retain a table index and their displayed answer.
        if (archive.length >= 3 && JSON.stringify(history).length > 32000) {
          const latest = history.findLastIndex((m) => m.role === "user");
          const recent = history.splice(latest);
          history.length = 0;
          for (const entry of archive.slice(0, -1)) {
            const index = entry.ids.map((id) => {
              const r = results.get(id)!;
              const fields = r.columns
                .filter((c) => !r.name.startsWith("lista_") || indexed(c.name))
                .map((c) => c.name)
                .join(",");
              const filters =
                r.name === "calcular"
                  ? Object.keys(r.filters).join(",")
                  : JSON.stringify(r.filters);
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
        savedHistory = history;
        savedArchive = archive;
        savedResults = results;
      }
    } catch (error) {
      if (fatal) throw fatal;
      if (error instanceof SpendingLimit) throw error;
      const end = performance.now();
      turn.ms = Math.round(end - start);
      failTurn(
        failure ?? error,
        turn,
        turns.length + 1,
        phase,
        started ? Math.round(end - started) : undefined,
      );
    }
    turn.ms = Math.round(performance.now() - start);
    turns.push(turn);
    options.onTurn?.(turn);
  }
  return turns;
}
