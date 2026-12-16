import { withChatToolRead } from "../../packages/api/src/chat/tool-read.js";
import { academico } from "../listas/academico.js";
import { data, hora } from "../listas/base.js";
import { today } from "./fixture.js";
import { descricoes as originals, listar as read } from "../listas/index.js";
import { carga } from "./carga.js";
import { table, Feedback, norm, type Gate } from "./gate.js";
import type { Result, Row } from "./contract.js";
import { columns } from "./columns.js";

export const schemas = {
  ...columns,
  lista_destinos: Object.fromEntries(
    "data:d mes:t dia_semana:t hora:t turno:t fim:t professor:t aula:t turma:t estagio:t nivel:t trilha:t vagas:n formato:t"
      .split(" ")
      .map((f) => f.split(":")),
  ),
  lista_carga: Object.fromEntries(
    "data:d mes:t dia_semana:t professor:t turno:t hora:t fim:t horas:n turma:t estagio:t horas_turma:n horas_reposicao:n horas_teste:n atividades:n tipos:t"
      .split(" ")
      .map((f) => f.split(":")),
  ),
  lista_aulas: Object.fromEntries(
    Object.entries(columns.lista_aulas!)
      .map(([k, t]) => [k === "realizada" ? "registro_com_chamada" : k, t])
      .concat([["situacao_chamada", "t"]]),
  ),
} as Record<string, Record<string, string>>;
export function descricoes(g: Gate) {
  const list = originals(g);
  if (list.lista_turmas && g.access.has("appointments.destinations"))
    list.lista_destinos =
      "Reposição em turma: aula futura elegível por data, de e ate obrigatórios. Vagas pela ocupação atual, sem garantir compatibilidade individual.";
  if (list.lista_materiais) list.lista_materiais += " Não há registro de estoque ou entrega.";
  if (list.lista_aulas)
    list.lista_aulas =
      "Aula por data. Base de chamadas: todas até o corte, conte chamada_confirmada=false. situacao_chamada confirmada, faltando (encerrada sem chamada) ou futura. registro_com_chamada exige ambos.";
  if (list.lista_visitas) list.lista_visitas += " Sem confirmação da família.";
  if (list.lista_notas)
    list.lista_notas +=
      " Pareie blocos pela mesma avaliacao, mesmo se o aluno mudou de nível. Última prova pela data da prova.";
  if (list.lista_aulas && list.lista_agendamentos)
    list.lista_carga =
      "Carga docente datada. Intervalos por professor sem duplicar simultâneos. Some horas para total de relógio; horas por tipo podem se sobrepor. Inclui aulas e atendimentos, não visitas. Sem teto contratual.";
  return list;
}
export async function listar(g: Gate, name: string, f: Record<string, unknown>): Promise<Result> {
  if (!["lista_carga", "lista_aulas", "lista_presencas", "lista_destinos"].includes(name))
    return read(g, name, f);
  const meaning = descricoes(g)[name];
  if (!meaning) throw new Feedback("Sem acesso a esta lista.");
  const { de, ate, ...eq } = f;
  for (const [key, value] of Object.entries(eq)) {
    if (
      !Object.hasOwn(schemas[name]!, key) ||
      (value !== null && !["number", "boolean", "string"].includes(typeof value))
    )
      throw new Feedback(
        "Filtro não aplicado: " +
          key +
          ". Use de, ate ou igualdade em " +
          Object.keys(schemas[name]!).join(", "),
      );
  }
  for (const value of [de, ate])
    if (
      value !== undefined &&
      (typeof value !== "string" ||
        !/^\d{4}-\d\d-\d\d$/.test(value) ||
        !Number.isFinite(Date.parse(value)) ||
        new Date(value).toISOString().slice(0, 10) !== value)
    )
      throw new Feedback("Use de e ate em AAAA-MM-DD.");
  if (typeof de === "string" && typeof ate === "string" && de > ate)
    throw new Feedback("Intervalo invertido.");
  const range = { de, ate };
  let rows: Row[];
  if (name === "lista_presencas") {
    rows = await withChatToolRead(g.db, async (tx) => {
      await g.auth(tx);
      return academico.lista_presencas.read({
        tx,
        g,
        range: {
          ...(de ? { gte: new Date(String(de)) } : {}),
          ...(ate ? { lte: new Date(String(ate)) } : {}),
        },
        id: (key) => (key ? g.token(key) : null),
      });
    });
  } else if (name === "lista_destinos") {
    if (typeof de !== "string" || typeof ate !== "string")
      throw new Feedback("Informe de e ate em AAAA-MM-DD para os destinos.");
    const classes = await read(g, "lista_turmas", {});
    const index = new Map(classes.rows.map((r) => [r.turma, r]));
    rows = [];
    // Preserve the app's seven-day window, responsibility and eligibility rules.
    for (let date = de < today ? today : de; date <= ate;) {
      const end = new Date(Date.parse(date) + 6 * 86400000).toISOString().slice(0, 10);
      const page = await g.query("appointments.destinations", {
        date,
        through: end < ate ? end : ate,
      });
      if (page.cut) throw new Feedback("Destinos incompletos. Restrinja o período.");
      for (const r of page.rows) {
        const turma = g.token(r.classId);
        const c = index.get(turma);
        if (!c) throw new Feedback("Ocupação indisponível para uma das turmas.");
        rows.push({
          ...data(r.date),
          ...hora(r.startTime),
          fim: r.endTime,
          professor: g.token(r.teacher.id),
          aula: g.token(r.id),
          turma,
          estagio: c.estagio,
          nivel: c.nivel,
          trilha: c.trilha,
          vagas: c.vagas,
          formato: r.format,
        });
      }
      if (end >= ate) break;
      date = new Date(Date.parse(end) + 86400000).toISOString().slice(0, 10);
    }
  } else if (name === "lista_carga") {
    const [lessons, appointments] = await Promise.all([
      read(g, "lista_aulas", range),
      read(g, "lista_agendamentos", range),
    ]);
    if (lessons.cut || appointments.cut)
      throw new Feedback("Carga incompleta, restrinja o período.");
    rows = carga(lessons.rows, appointments.rows);
  } else {
    const { situacao_chamada, registro_com_chamada, ...direct } = eq;
    const list = await read(g, name, { ...range, ...direct });
    rows = list.rows.map(({ realizada, ...r }) => ({
      ...r,
      registro_com_chamada: realizada,
      situacao_chamada: r.chamada_confirmada
        ? "confirmada"
        : r.chamada_pendente
          ? "faltando"
          : "futura",
    }));
  }
  rows = rows.filter((r) =>
    Object.entries(eq).every(
      ([k, v]) =>
        r[k] === v || (typeof v === "string" && typeof r[k] === "string" && norm(r[k]) === norm(v)),
    ),
  );
  const out = table(name, rows, f);
  if (!rows.length)
    out.columns = Object.entries(schemas[name]!).map(([name, code]) => ({
      name,
      type: code === "d" ? "date" : code === "b" ? "boolean" : code === "n" ? "number" : "text",
    }));
  return { ...out, meaning };
}

// Apply display-name and curriculum searches only to records returned by the permitted read.
export async function consultList(g: Gate, name: string, filters: Record<string, unknown>) {
  const { nomeContem, nomeComeca, campoNome, ...rest } = filters;
  const schema = schemas[name]!;
  if (nomeComeca !== undefined || nomeContem !== undefined || campoNome !== undefined) {
    const term = nomeComeca ?? nomeContem;
    if (
      typeof campoNome !== "string" ||
      !Object.hasOwn(schema, campoNome) ||
      ![
        "professor",
        "titular",
        "substituto",
        "aluno",
        "pagador",
        "responsavel",
        "fornecedor",
        "interessado",
        "colaborador",
      ].includes(campoNome) ||
      typeof term !== "string" ||
      !term.trim() ||
      (nomeComeca !== undefined && nomeContem !== undefined)
    )
      throw new Feedback(
        "Use campoNome com a coluna de pessoa e um filtro nomeComeca ou nomeContem.",
      );
  }
  const text: Record<string, string> = {};
  for (const k of ["trilha", "estagio", "nivel"]) {
    const value = rest[k];
    if (Object.hasOwn(schema, k) && typeof value === "string" && value.trim()) {
      text[k] = norm(value);
      delete rest[k];
    }
  }
  const result = await listar(g, name, rest);
  let rows = result.rows;
  const applied = { ...filters };
  for (const [k, term] of Object.entries(text)) {
    const options = [
      ...new Set(rows.map((r) => r[k]).filter((v): v is string => typeof v === "string")),
    ];
    const exact = options.filter((v) => norm(v) === term);
    const matches = exact.length
      ? exact
      : options.filter((v) =>
          norm(v)
            .split(/[^a-z0-9]+/)
            .includes(term),
        );
    if (options.length && !matches.length)
      throw new Feedback("Confira " + k + " entre " + options.slice(0, 30).join(", "));
    rows = rows.filter((r) => matches.includes(String(r[k])));
    applied[k] = matches.length > 1 ? matches : (matches[0] ?? filters[k]);
  }
  if (typeof campoNome === "string") {
    const term = String(nomeComeca ?? nomeContem);
    rows = rows.filter((r) => g.matchesName(r[campoNome], term, nomeComeca !== undefined));
  }
  return { ...result, rows, total: rows.length, filters: applied };
}
