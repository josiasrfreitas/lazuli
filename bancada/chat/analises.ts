import { describeProofs, withProofs } from "./proofs.js";
import { registros, grade, schoolDay } from "./grade.js";
import { flags, states, reposicao, renewals, entradas } from "./estados.js";
import { movimentos, visitas, materiais } from "./historico.js";
import { acordos, classify } from "./acordos.js";
import { conflitos } from "./conflitos.js";
import { withChatToolRead } from "../../packages/api/src/chat/tool-read.js";
import { academico } from "../listas/academico.js";
import { data, hora } from "../listas/base.js";
import { today } from "./fixture.js";
import { descricoes as originals, listar as read } from "../listas/index.js";
import { carga } from "./carga.js";
import { table, Feedback, norm, type Gate } from "./gate.js";
import type { Result, Row } from "./contract.js";
import { columns, personColumn, indexed } from "./columns.js";

export const schemas = {
  ...columns,
  ...Object.fromEntries(Object.entries(flags).map(([k, v]) => [k, { ...columns[k], ...v }])),
  lista_alunos: {
    ...Object.fromEntries(Object.entries(columns.lista_alunos!).filter(([k]) => k !== "entrada")),
    ...flags.lista_alunos,
    professor: "t",
    estagio_turma: "t",
    trilha: "t",
  },
  lista_visitas: {
    ...columns.lista_visitas,
    matriculado: "b",
    estagio_cadastro: "t",
    situacao_cadastro: "t",
    aluno: "t",
  },
  lista_materiais: { ...columns.lista_materiais, titulos: "t" },
  lista_movimentos: Object.fromEntries(
    "data:d mes:t dia_semana:t movimento:t aluno:t matricula:t turma:t turma_anterior:t tipo:t situacao:t motivo:t data_anterior:d"
      .split(" ")
      .map((f) => f.split(":")),
  ),
  lista_acordos: Object.fromEntries(
    "data:d mes:t dia_semana:t acordo:t tipo_acordo:t negociador:t pagador:t aluno:t contrato:t parcela:t numero:n vencimento_anterior:d vencimento_acordado:d vencimento:d situacao:t quitacao:d dias_atraso:n saldo_reais:n proximo_vencimento:d mensalidades_abertas_reais:n mensalidades_atrasadas_reais:n"
      .split(" ")
      .map((f) => f.split(":")),
  ),
  lista_destinos: Object.fromEntries(
    "data:d mes:t dia_semana:t hora:t turno:t fim:t professor:t aula:t turma:t estagio:t trilha:t vagas:n formato:t aluno:t turmas_em_conflito:t"
      .split(" ")
      .map((f) => f.split(":")),
  ),
  lista_carga: Object.fromEntries(
    "data:d mes:t dia_semana:t professor:t turno:t hora:t fim:t horas:n turma:t estagio:t horas_turma:n horas_reposicao_fora_da_aula:n horas_teste:n horas_outros:n atendimentos_durante_a_aula:n atividades:n tipos:t"
      .split(" ")
      .map((f) => f.split(":")),
  ),
  lista_aulas: Object.fromEntries(
    Object.entries(columns.lista_aulas!)
      .map(([k, t]) => [k === "realizada" ? "registro_com_chamada" : k, t])
      .concat([
        ["situacao_chamada", "t"],
        ["cancelada", "b"],
      ]),
  ),
} as Record<string, Record<string, string>>;
for (const name of ["lista_turmas", "lista_horarios"]) {
  const { nivel, ...schema } = schemas[name]!;
  schemas[name] = schema;
}
for (const name of registros) {
  const { dia_semana, ...fields } = schemas[name]!;
  schemas[name] = {
    ...fields,
    dias_da_turma: "t",
    ...(name === "lista_rematriculas" ? { estagio: "t" } : {}),
  };
}
export function descricoes(g: Gate) {
  const list = originals(g);
  if (list.lista_alunos)
    list.lista_alunos +=
      " Alunos ativos no Início: cadastro_ativo=true (situação ACTIVE), mesmo sem turma. Em Análises: matriculado_no_semestre_atual=true (matrícula vigente hoje em semestre em curso). matriculado e matriculado_agora verificam só vigência, sem restringir semestre. estagio é a progressão individual ou o estágio da turma quando não há progressão. estagio_turma, professor, trilha e dias são da turma atual.";
  if (list.lista_matriculas)
    list.lista_matriculas +=
      " Para a base de um semestre, selecione semestre e conte alunos distintos, não cadastros ativos. ocupa_vaga vale hoje.";
  if (list.lista_rematriculas)
    list.lista_rematriculas =
      "Turma e estagio são da origem. Todos os elegíveis por início do semestre alvo, inclusive sem proposta. Publicação exige publicada=true, recusa exige recusada=true. situacao é da campanha, confirmacao também inclui entrada direta.";
  if (list.lista_reposicoes)
    list.lista_reposicoes =
      "Falta por data da aula perdida. Minutos perdidos = repostos + agendados + livres. Por realizar = agendados + livres. a_agendar indica minutos livres.";
  if (list.lista_recebimentos)
    list.lista_recebimentos += " Boleto é meio de pagamento. Não confirma repasse bancário.";
  if (list.lista_pagamentos)
    list.lista_pagamentos +=
      " metodo=BOLETO identifica o meio de pagamento histórico, tipo=TUITION identifica mensalidade. São filtros independentes.";
  if (list.lista_parcelas) list.lista_parcelas += " Mensalidade não indica pagamento por boleto.";
  for (const key of [
    "lista_alunos",
    "lista_interessados",
    "lista_parcelas",
    "lista_contratos",
    "lista_rematriculas",
  ]) {
    if (list[key]) list[key] += " A situação atual não comprova a situação na data filtrada.";
  }
  if (list.lista_presencas) list.lista_presencas += " Para frequência use só aulas até hoje.";
  if (list.lista_matriculas && g.access.has("classes.actions"))
    list.lista_movimentos =
      "Histórico de matrícula por data efetiva, incluindo saídas, pausas e retornos. APPLIED é efetivado. Motivo cadastral, sem relato livre. Confira lista_matriculas para saídas sem evento.";
  if (list.lista_parcelas && list.lista_contratos)
    list.lista_acordos =
      "Renegociação por data do acordo e parcela afetada. tipo_acordo=parcela refere-se à parcela existente. Adiar o vencimento não comprova parcelamento nem contrato novo. Saldo e atraso atuais. Mensalidades normais do pagador fora de acordos: conte só uma vez por pagador.";
  if (list.lista_turmas && list.lista_aulas && g.access.has("appointments.destinations"))
    list.lista_destinos =
      "Reposição em turma: aula futura elegível por data, de e ate obrigatórios. Com aluno exclui conflitos da grade e atendimentos dele. Para grupo use filtro turma_origem para excluir automaticamente a própria turma e as simultâneas. Vagas atuais, não garanta encaixes.";
  if (list.lista_materiais) list.lista_materiais += " Não há registro de estoque ou entrega.";
  if (list.lista_aulas)
    list.lista_aulas =
      "Aula não cancelada por data. A próxima aula é a primeira que começa depois de agora, inclusive hoje. Experiência do professor no estágio exige aula dada (registro_com_chamada=true), só agendamento não basta. Base de chamadas: todas até o corte, conte chamada_confirmada=false. situacao_chamada confirmada, faltando (encerrada sem chamada) ou futura.";
  if (list.lista_visitas)
    list.lista_visitas +=
      " estagio é o nível do teste; estagio_cadastro é a indicação na ficha, mesmo sem correção. Sem confirmação da família.";
  if (list.lista_notas)
    list.lista_notas +=
      " Pareie blocos pela mesma avaliacao, mesmo se o aluno mudou de nível. Última prova pela data da prova.";
  if (list.lista_aulas && list.lista_agendamentos)
    list.lista_carga =
      "Carga docente datada. Intervalos por professor sem duplicar simultâneos. Some horas para total de relógio; parcelas de horas exclusivas, atendimento dentro da aula não aumenta carga. Inclui aulas e atendimentos, não visitas. Sem teto contratual.";
  describeProofs(g, list);
  return list;
}
export async function listar(g: Gate, name: string, f: Record<string, unknown>): Promise<Result> {
  if (
    !Object.hasOwn(flags, name) &&
    ![
      "lista_movimentos",
      "lista_materiais",
      "lista_visitas",
      "lista_acordos",
      "lista_carga",
      "lista_aulas",
      "lista_presencas",
      "lista_destinos",
    ].includes(name)
  )
    return { ...(await read(g, name, f)), meaning: descricoes(g)[name] };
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
          Object.keys(schemas[name]!).filter(indexed).join(", "),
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
  if (Object.hasOwn(flags, name)) {
    const base = await read(g, name, range);
    if (base.cut) throw new Feedback("Consulta incompleta para conferir a situação.");
    rows =
      name === "lista_rematriculas"
        ? await renewals(g, base.rows)
        : name === "lista_reposicoes"
          ? base.rows.map(reposicao)
          : base.rows.map((r) => ({ ...r, ...states(name, r) }));
    if (name === "lista_alunos") rows = await entradas(g, rows);
    if (name === "lista_parcelas") rows = await classify(g, rows);
    rows = await withProofs(g, name, rows);
  } else if (name === "lista_movimentos") {
    rows = await movimentos(g, de as string | undefined, ate as string | undefined);
  } else if (name === "lista_visitas") {
    rows = originals(g).lista_interessados
      ? await visitas(g, range)
      : (await read(g, name, range)).rows;
  } else if (name === "lista_materiais") {
    rows = await materiais(g, range);
  } else if (name === "lista_acordos") {
    rows = await acordos(g, de as string | undefined, ate as string | undefined);
  } else if (name === "lista_presencas") {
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
    const aluno = eq.aluno;
    if (
      aluno !== undefined &&
      (typeof aluno !== "string" || !aluno.startsWith("ALUNO_") || !g.ids.has(aluno))
    )
      throw new Feedback("Informe uma referência de aluno válida.");
    const [classes, lessons, enrollments, appointments] = await Promise.all([
      read(g, "lista_turmas", {}),
      read(g, "lista_aulas", range),
      aluno ? read(g, "lista_matriculas", { aluno }) : null,
      aluno ? read(g, "lista_agendamentos", { ...range, aluno }) : null,
    ]);
    if ([classes, lessons, enrollments, appointments].some((t) => t?.cut))
      throw new Feedback("Grade incompleta para conferir conflitos.");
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

          trilha: c.trilha,
          vagas: c.vagas,
          formato: r.format,
        });
      }
      if (end >= ate) break;
      date = new Date(Date.parse(end) + 86400000).toISOString().slice(0, 10);
    }
    rows = conflitos(
      rows,
      lessons.rows,
      enrollments?.rows ?? [],
      appointments?.rows ?? [],
      aluno as string | undefined,
    );
  } else if (name === "lista_carga") {
    const [lessons, appointments] = await Promise.all([
      read(g, "lista_aulas", range),
      read(g, "lista_agendamentos", range),
    ]);
    if (lessons.cut || appointments.cut)
      throw new Feedback("Carga incompleta, restrinja o período.");
    rows = carga(lessons.rows, appointments.rows);
  } else {
    const { situacao_chamada, registro_com_chamada, cancelada, ...direct } = eq;
    const list = await read(g, name, { ...range, ...direct });
    rows = list.rows.map(({ realizada, ...r }) => ({
      ...r,
      registro_com_chamada: realizada,
      cancelada: false,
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
  const { nomeContem, nomeComeca, campoNome: requestedField, ...rest } = filters;
  const fragment = nomeComeca ?? nomeContem;
  const inferred =
    typeof fragment === "string" ? g.personRef(fragment)?.split("_")[0]?.toLowerCase() : undefined;
  const campoNome = requestedField === undefined ? inferred : requestedField;
  const schema = schemas[name]!;
  const groups = new Map<string, Set<string>>();
  const fragments = new Map<string, string>();
  for (const [field, value] of Object.entries(rest)) {
    if (typeof value !== "string" || !personColumn(field) || !Object.hasOwn(schema, field))
      continue;
    const ref = g.personRef(value);
    if (ref) rest[field] = ref;
    else if (/^BUSCA_\d+$/.test(value)) {
      fragments.set(field, value);
      delete rest[field];
    }
  }
  for (const [field, id] of Object.entries(rest)) {
    if (typeof id !== "string" || !id.startsWith("GRUPO_")) continue;
    const members = g.groupMembers.get(id);
    if (!members || !Object.hasOwn(schema, field) || !personColumn(field))
      throw new Feedback("Use um grupo válido em uma coluna de pessoa.");
    groups.set(field, members);
    delete rest[field];
  }
  const origin = name === "lista_destinos" ? rest.turma_origem : undefined;
  if (origin !== undefined) {
    if (typeof origin !== "string" || !origin.startsWith("TURMA_") || !g.ids.has(origin))
      throw new Feedback("Informe referência válida da turma de origem.");
    delete rest.turma_origem;
  }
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
  // Validate categories against the same source, before intersecting valid filters.
  const partial = new Set([
    "trilha",
    "estagio",
    "estagio_cadastro",
    "estagio_turma",
    "estagio_destino",
  ]);
  if ("nivel" in rest || "nivel_cadastro" in rest || "estagio_atual" in rest)
    throw new Feedback(
      "Use estagio com código ou nome. Colunas disponíveis: " +
        Object.keys(schema).filter(indexed).join(", "),
    );
  for (const k of Object.keys(rest)) {
    if (
      schema[k] !== "t" ||
      ["dias_da_turma", "turma", "matricula", "aula", "mes", "hora", "fim", "hora_grade"].includes(
        k,
      ) ||
      personColumn(k)
    )
      continue;
    const value = rest[k];
    if (typeof value === "string" && !/^[A-Z]+_\d+$/.test(value)) {
      text[k] = norm(value);
      delete rest[k];
    }
  }
  if (
    registros.has(name) &&
    (Object.hasOwn(rest, "dia_semana") || Object.hasOwn(rest, "dia_da_semana_do_registro"))
  )
    throw new Feedback(
      "Use dias_da_turma para o dia de aula. Para o dia do registro, use period sobre data com unit weekday.",
    );
  const special: Record<string, unknown> = {};
  if (registros.has(name))
    for (const field of [
      "dias_da_turma",
      ...(name === "lista_rematriculas" ? ["estagio"] : []),
      ...(name === "lista_alunos" ? ["professor", "estagio_turma", "trilha"] : []),
    ]) {
      if (Object.hasOwn(rest, field)) {
        if (rest[field] !== null && typeof rest[field] !== "string")
          throw new Feedback("Filtro inválido em " + field);
        special[field] = rest[field];
        delete rest[field];
      }
    }
  let result = await listar(g, name, rest);
  if (registros.has(name)) {
    const allowed = originals(g);
    const schedule = allowed.lista_horarios ? await read(g, "lista_horarios", {}) : undefined;
    const classes =
      (name === "lista_rematriculas" || name === "lista_alunos") && allowed.lista_turmas
        ? await read(g, "lista_turmas", {})
        : undefined;
    if (schedule?.cut || classes?.cut || result.cut)
      throw new Feedback("Lista incompleta para cruzar a grade.");
    if (
      (!schedule && "dias_da_turma" in special) ||
      (!classes &&
        ((name === "lista_rematriculas" && ("estagio" in special || "estagio" in text)) ||
          (name === "lista_alunos" &&
            ["professor", "estagio_turma", "trilha"].some(
              (k) => k in special || k in text || groups.has(k) || campoNome === k,
            ))))
    )
      throw new Feedback("Sem acesso à grade da turma.");
    const comparison = special.dias_da_turma != null ? schoolDay(special.dias_da_turma) : null;
    const selected = grade(name, result.rows, schedule?.rows ?? [], classes?.rows ?? []).filter(
      (row) =>
        Object.entries(special).every(([key, value]) => {
          if (key === "dias_da_turma" && comparison)
            return String(row[key])
              .split(", ")
              .some((d) => norm(d) === comparison);
          return (
            row[key] === value ||
            (typeof value === "string" &&
              typeof row[key] === "string" &&
              norm(row[key]) === norm(value))
          );
        }),
    );
    const out = table(name, selected, filters);
    if (!selected.length)
      out.columns = Object.entries(schemas[name]!).map(([name, t]) => ({
        name,
        type: t === "n" ? "number" : t === "d" ? "date" : t === "b" ? "boolean" : "text",
      }));
    result = { ...out, meaning: result.meaning };
  }
  if ("estagio" in schema) {
    const codes = new Map<string, string | null>();
    for (const [code, label] of g.stages) {
      const key = norm(label);
      codes.set(key, codes.has(key) ? null : code);
    }
    const fields = Object.keys(schema).filter((k) => k === "estagio" || k.startsWith("estagio_"));
    for (const row of result.rows) {
      delete row.nivel;
      for (const key of fields) {
        const v = row[key];
        if (typeof v === "string" && !g.stages.has(v)) row[key] = codes.get(norm(v)) ?? v;
      }
    }
    result.columns = result.columns.filter((c) => c.name !== "nivel");
  }
  let rows = result.rows;
  const applied = { ...filters };
  for (const [field, value] of Object.entries(rest))
    if (personColumn(field)) applied[field] = value;
  for (const [field, term] of fragments) {
    rows = rows.filter((r) => g.matchesName(r[field], term, false));
    applied[field] = [...new Set(rows.map((r) => r[field]))];
  }
  for (const [key, members] of groups) {
    rows = rows.filter((r) => members.has(String(r[key])));
    applied[key] = [
      ...new Set(result.rows.map((r) => r[key]).filter((v) => members.has(String(v)))),
    ];
  }
  for (const [k, term] of Object.entries(text)) {
    const options = [
      ...new Set(result.rows.map((r) => r[k]).filter((v): v is string => typeof v === "string")),
    ];
    const stage = k === "estagio" || k.startsWith("estagio_");
    const label = (v: string) => (stage ? (g.stages.get(v) ?? v) : v);
    const exact = options.filter((v) => norm(v) === term || norm(label(v)) === term);
    const phrase = (v: string) =>
      " " +
      norm(v)
        .split(/[^a-z0-9]+/)
        .filter(Boolean)
        .join(" ") +
      " ";
    const matches =
      exact.length || !partial.has(k)
        ? exact
        : options.filter(
            (v) => phrase(term).trim() !== "" && phrase(label(v)).includes(phrase(term)),
          );
    if (options.length && !matches.length)
      throw new Feedback("Confira " + k + " entre " + options.slice(0, 30).join(", "));
    rows = rows.filter((r) => matches.includes(String(r[k])));
    applied[k] = matches.length > 1 ? matches : (matches[0] ?? filters[k]);
  }
  if (typeof origin === "string")
    rows = rows.filter((r) => !String(r.turmas_em_conflito).split(",").includes(origin));
  if (typeof campoNome === "string") {
    const term = String(nomeComeca ?? nomeContem);
    const ref = g.personRef(term);
    rows = rows.filter((r) => g.matchesName(r[campoNome], term, nomeComeca !== undefined));
    if (ref) {
      delete applied.nomeContem;
      delete applied.nomeComeca;
      delete applied.campoNome;
      applied[campoNome] = ref;
    }
  }
  return { ...result, rows, total: rows.length, filters: applied };
}
