import assert from "node:assert/strict";
import { withChatToolRead } from "../../packages/api/src/chat/tool-read.js";
import { gate, Feedback } from "../chat/gate.js";
import { shutdown } from "../chat/fixture.js";
import { listar, descricoes } from "./index.js";
async function prova() {
  const g = await gate();
  const raw = (v: any) => g.ids.get(v);
  async function check(n: string, sql: string, filters = {}) {
    const t = performance.now();
    const r = await listar(g, "lista_" + n, filters);
    const elapsed = performance.now() - t;
    const rows = await withChatToolRead(g.db, (tx) =>
      tx.$queryRawUnsafe<{ n: bigint }[]>("select count(*) n from " + sql),
    );
    assert.equal(r.total, Number(rows[0].n), n);
    console.log(n, r.total, Math.round(elapsed), "ms");
    return r.rows;
  }
  const nov = { de: "2026-11-01", ate: "2026-11-30" };
  const aulas = await check(
    "aulas",
    '"ClassSession" where deleted_at is null and cancelled_at is null',
  );
  const a = aulas[0];
  assert.ok(
    (await g.query("classes.sessions", { id: a.turma })).rows.some(
      (s) => s.id === raw(a.aula) && s.startTime.toISOString().slice(11, 16) === a.hora,
    ),
  );
  await assert.rejects(listar(g, "lista_presencas"), Feedback);
  const p = (
    await check(
      "presencas",
      `"Attendance" a join "ClassSession" s on a.class_session_id=s.id where a.deleted_at is null and s.attendance_confirmed_at is not null and s.date between '2026-11-01' and '2026-11-30'`,
      nov,
    )
  )[0];
  assert.ok(
    (await g.query("attendance.sessionRoster", { sessionId: p.aula })).raw.entries.some(
      (e: any) => e.studentId === raw(p.aluno) && e.committedStatus === p.situacao,
    ),
  );
  const n = (await check("notas", '"AssessmentGrade" where deleted_at is null'))[0];
  assert.ok(
    (await g.query("assessments.student", { studentId: n.aluno })).rows.some(
      (s) =>
        s.assessmentId === raw(n.avaliacao) &&
        s.grades.some(
          (v: any) => v.phase === n.bloco && v.competence === n.prova && Number(v.score) === n.nota,
        ),
    ),
  );
  const f = await check(
    "reposicoes",
    `"Attendance" a join "ClassSession" s on a.class_session_id=s.id where a.status='ABSENT' and a.deleted_at is null and s.attendance_confirmed_at is not null`,
  );
  const faltas = await g.query("appointments.absences", {
    from: nov.de,
    through: nov.ate,
    onlyOpen: false,
  });
  assert.equal(f.filter((r) => r.mes === "2026-11").length, faltas.total);
  const parcelas = await check(
    "parcelas",
    '"Installment" i join "Order" o on o.id=i.order_id where i.deleted_at is null and o.deleted_at is null and o.cancelled_at is null',
  );
  const tela = await g.query("finance.installments", { dueFrom: nov.de, dueTo: nov.ate });
  assert.equal(parcelas.filter((r) => r.mes === "2026-11").length, tela.total);
  for (const r of tela.rows)
    assert.equal(
      parcelas.find((a) => raw(a.parcela) === r.installmentId)?.saldo_reais,
      r.collectibleBalanceCents / 100,
    );
  const pagamentos = await check("pagamentos", '"PaymentAllocation" where deleted_at is null');
  const pg = pagamentos[0];
  assert.ok(
    (await g.query("finance.installmentPayments", { installmentId: pg.parcela })).rows.some(
      (r) => r.id === raw(pg.pagamento) && r.amountCents / 100 === pg.valor_reais,
    ),
  );
  const despesas = await check("despesas", '"PayableInstallment" where deleted_at is null');
  const pagar = await g.query("finance.payables", { status: "todas" });
  assert.equal(pagar.total, despesas.length);
  for (const r of pagar.rows)
    assert.equal(despesas.find((d) => raw(d.parcela) === r.id)?.saldo_reais, r.openCents / 100);
  const contratos = await check(
    "contratos",
    '"Contract" where deleted_at is null and command_id is not null',
  );
  const c = contratos[0];
  assert.ok(
    (await g.query("finance.listContracts", { studentId: c.aluno })).rows.some(
      (r) => r.id === raw(c.contrato) && r.status === c.situacao,
    ),
  );
  for (const role of ["SECRETARY", "COORDINATOR"]) {
    const viewer = await gate(role);
    assert.ok(!descricoes(viewer).lista_despesas);
    await assert.rejects(listar(viewer, "lista_despesas"), Feedback);
  }
}
prova()
  .catch((e) => {
    console.error(
      e.name,
      e.code,
      e.stack?.split("\n").filter((s: string) => s.includes("listas/")),
      e.actual,
      e.expected,
    );
    process.exitCode = 1;
  })
  .finally(shutdown);
