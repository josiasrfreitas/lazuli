import { fixture, shutdown } from "../chat/fixture.js";
try {
  await fixture();
  const { gate } = await import("../chat/gate.js");
  const { listar } = await import("../listas/index.js");
  const { oracle } = await import("./db.js");
  const g = await gate();
  const periods = [
    ["2026-11-01", "2026-11-30"],
    ["2026-12-01", "2026-12-13"],
  ];
  for (const [de, ate] of periods) {
    const cases = {
      lista_aulas: ["aulas", "dia", "count(confirmada)", "chamada_confirmada"],
      lista_notas: ["provas", "dia", "sum(nota)", "nota"],
      lista_presencas: ["presencas", "dia", "sum(presente)", "presente"],
      lista_reposicoes: ["faltas", "dia", "sum(minutos-repostos-marcados)", "pendentes"],
    };
    const turns = Object.entries(cases).map(([q, [view, col, measure]]) => ({
      q,
      subject: q,
      sql: `select count(*) n,coalesce(${measure},0) valor from ${view} where ${col} between '${de}' and '${ate}'`,
    }));
    const truth = (await oracle([{ id: "listas", goal: "controles", turns }])).get("listas")!;
    for (const [i, t] of turns.entries()) {
      const { rows } = await listar(g, t.q, { de, ate });
      const key = Object.values(cases)[i]![3]!;
      const sum = rows.reduce((s, r) => s + Number(r[key]), 0);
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
