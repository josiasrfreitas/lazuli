import { fixture, shutdown } from "../chat/fixture.js";
try {
  await fixture();
  const { gate } = await import("../chat/gate.js");
  const { listar } = await import("../listas/index.js");
  const { oracle } = await import("./db.js");
  const g = await gate();
  for (const [name, view] of [
    ["turmas", "vagas"],
    ["horarios", "grade"],
  ]) {
    const result = await listar(g, "lista_" + name, { semestre: "2026.2" });
    const reference = (
      await oracle([
        {
          id: "turmas",
          goal: "turmas",
          turns: [
            {
              q: name,
              subject: name,
              sql: "select count(*) n,sum(capacidade) lugares from " + view,
            },
          ],
        },
      ])
    ).get("turmas")![0]!.rows[0]!;
    const total = result.rows.reduce((s, r) => s + Number(r.capacidade), 0);
    console.log(name, result.total, total, reference);
    if (result.total !== reference.n || total !== reference.lugares) process.exitCode = 1;
  }
  const periods = [
    ["2026-11-01", "2026-11-30"],
    ["2026-12-01", "2026-12-13"],
  ];
  for (const [de, ate] of periods) {
    const cases = {
      lista_saidas: ["contas where pago>0", "dia", "sum(pago)", "valor_reais"],
      lista_recebimentos: ["pagamentos", "dia", "sum(valor)", "valor_reais"],
      lista_parcelas: ["saldos", "dia", "sum(saldo)", "saldo_reais"],
      lista_despesas: ["contas", "vence", "sum(saldo)", "saldo_reais"],
      lista_visitas: ['"EntryVisit" where deleted_at is null', "date", "count(*)", ""],
      lista_interessados: [
        '"AdmissionCandidate" where deleted_at is null',
        "(created_at at time zone 'America/Sao_Paulo')::date",
        "count(*)",
        "",
      ],
      lista_contratos: [
        '"Contract" where deleted_at is null and command_id is not null',
        "agreed_on",
        "sum(monthly_amount_cents)/100.0",
        "mensalidade_reais",
      ],
      lista_pagamentos: [
        '"PaymentAllocation" a join pagamentos p on p.id=a.payment_entry_id where a.deleted_at is null',
        "p.dia",
        "sum(a.amount_cents)/100.0",
        "valor_reais",
      ],
      lista_aulas: ["aulas", "dia", "count(confirmada)", "chamada_confirmada"],
      lista_notas: ["provas", "dia", "sum(nota)", "nota"],
      lista_presencas: ["presencas", "dia", "sum(presente)", "presente"],
      lista_reposicoes: ["faltas", "dia", "sum(minutos-repostos-marcados)", "pendentes"],
    };
    const turns = Object.entries(cases).map(([q, [view, col, measure]]) => ({
      q,
      subject: q,
      sql: `select count(*) n,coalesce(${measure},0) valor from ${view} ${view.includes(" where ") ? "and" : "where"} ${col} between '${de}' and '${ate}'`,
    }));
    const truth = (await oracle([{ id: "listas", goal: "controles", turns }])).get("listas")!;
    for (const [i, t] of turns.entries()) {
      const { rows } = await listar(g, t.q, { de, ate });
      const key = Object.values(cases)[i]![3]!;
      const sum = key
        ? Math.round(100 * rows.reduce((s, r) => s + Number(r[key]), 0)) / 100
        : rows.length;
      const expected = truth[i]!.rows[0]!;
      console.log(de, t.q, rows.length, sum, expected);
      if (expected.n !== rows.length || expected.valor !== sum) process.exitCode = 1;
    }
  }
} catch (e) {
  console.log(e instanceof Error ? e.name : "erro");
  process.exitCode = 2;
} finally {
  await shutdown();
}
