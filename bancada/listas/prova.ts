import { columns } from "../chat/columns.js";
import { consultar } from "../chat/consultar.js";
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
    const r = await consultar(g, "lista_" + n, filters);
    const elapsed = performance.now() - t;
    assert.equal(r.cut, false);
    assert.deepEqual(
      Object.keys(columns[r.name]).sort(),
      r.columns.map((c) => c.name).sort(),
      r.name,
    );
    assert.equal(r.total, r.rows.length);
    assert.ok(
      !/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i.test(JSON.stringify(r.rows)),
      n,
    );
    const rows = await withChatToolRead(g.db, (tx) =>
      tx.$queryRawUnsafe<{ n: bigint }[]>("select count(*) n from " + sql),
    );
    assert.equal(r.total, Number(rows[0].n), n);
    console.log(n, r.total, Math.round(elapsed), "ms");
    return r.rows;
  }
  for (const [nome, key] of [
    ["lista_presencas", "aluno"],
    ["lista_parcelas", "pagador"],
    ["lista_aulas", "turma"],
  ]) {
    const empty = await consultar(g, nome, { de: "2099-01-01", ate: "2099-01-02", [key]: null });
    assert.equal(empty.total, 0);
    assert.ok(empty.columns.some((c) => c.name === key));
    await assert.rejects(consultar(g, nome, { de: "2099-01-01", inexistente: true }), Feedback);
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
  const s = (await check("saidas", '"SupplierPaymentAllocation" where deleted_at is null'))[0];
  assert.ok(
    (await g.query("finance.supplierPaymentHistory", { installmentId: s.parcela })).rows.some(
      (r) => r.id === raw(s.pagamento) && r.paidOn === s.data,
    ),
  );
  const rec = await check("recebimentos", '"PaymentEntry" where deleted_at is null');
  const aluno = parcelas.find((r) => r.aluno && r.pago_reais)!;
  const recibo = (await g.query("finance.studentPayments", { studentId: aluno.aluno })).rows[0];
  assert.equal(
    rec.find((r) => raw(r.pagamento) === recibo.id)?.taxa_reais,
    recibo.cardFeeCents / 100,
  );
  const m = (await check("matriculas", '"Enrollment" where deleted_at is null'))[0];
  assert.ok(
    (await g.query("classes.roster", { id: m.turma, situations: [] })).rows.some(
      (r) => r.id === raw(m.matricula) && r.exitReason === m.motivo,
    ),
  );
  const alunos = await check("alunos", '"Student" where deleted_at is null');
  const alunosTela = await g.query("students.list");
  assert.equal(alunosTela.total, alunos.length);
  for (const r of alunosTela.rows)
    assert.equal(alunos.find((a) => raw(a.aluno) === r.id)?.situacao, r.status);
  const turmas = await check("turmas", '"Class" where deleted_at is null');
  const horarios = await check("horarios", '"ClassScheduleSlot" where deleted_at is null');
  for (const r of (await g.query("classes.list")).rows) {
    assert.equal(turmas.find((a) => raw(a.turma) === r.id)?.alunos, r.occupancy);
    assert.equal(horarios.filter((a) => raw(a.turma) === r.id).length, r.scheduleSlots.length);
  }
  const professores = await check(
    "professores",
    '"TeacherProfile" where deleted_at is null and departure_date is null',
  );
  assert.equal(professores.length, (await g.query("teachers.directory")).total);
  const rem = await check(
    "rematriculas",
    `(select distinct student_id from "Enrollment" e join "Class" c on c.id=e.class_id join "Semester" h on h.id=c.semester_id where h.name='2026.2' and e.deleted_at is null and e.entry_date<=h.end_date and (e.exit_date is null or e.exit_date>h.end_date)) x`,
  );
  const totals = (await g.query("dashboard.reenrollment")).raw.totals;
  assert.equal(rem.filter((r) => r.situacao === "Confirmou").length, totals.confirmed);
  assert.equal(rem.filter((r) => r.situacao === "Pendente").length, totals.pending);
  const ag = (await check("agendamentos", '"PedagogicalAppointment" where deleted_at is null'))[0];
  assert.ok(
    (await g.query("appointments.list", { from: ag.data, through: ag.data })).rows.some(
      (r) => r.id === raw(ag.agendamento) && r.purpose === ag.tipo,
    ),
  );
  const leads = await check("interessados", '"AdmissionCandidate" where deleted_at is null');
  assert.equal(leads.length, (await g.query("admissions.list", { statuses: [] })).total);
  for (const queue of ["regular", "ppt", "unspecified"])
    assert.equal(
      leads.filter((r) => r.fila === queue).length,
      (await g.query("admissions.list", { queue })).total,
    );
  const v = (await check("visitas", '"EntryVisit" where deleted_at is null'))[0];
  assert.ok(
    (await g.query("admissions.byId", { id: v.interessado })).raw.visits.some(
      (r: any) => r.id === raw(v.visita) && r.kind === v.tipo,
    ),
  );
  const oc = await check("ocorrencias", '"PedagogicalOccurrence" where deleted_at is null');
  assert.equal(oc.length, (await g.query("occurrences.list")).total);
  const interv = await check("intervencoes", '"PedagogicalIntervention" where deleted_at is null');
  assert.equal(interv.length, (await g.query("interventions.list")).total);
  const ac = (await check("acompanhamentos", '"PedagogicalFollowUp" where deleted_at is null'))[0];
  assert.ok(
    (await g.query("interventions.byId", { id: ac.intervencao })).raw.followUps.some(
      (r: any) => r.id === raw(ac.acompanhamento),
    ),
  );
  const mat = (
    await check(
      "materiais",
      '"MaterialOrder" m join "Order" o on o.id=m.order_id where o.cancelled_at is null and o.deleted_at is null',
    )
  )[0];
  assert.ok(
    (await g.query("finance.studentMaterials", { studentId: mat.aluno })).raw.acquisitions.some(
      (r: any) => r.id === raw(mat.pedido) && r.chargedCents / 100 === mat.valor_reais,
    ),
  );
  const cal = await check(
    "calendario",
    '(select id from "Semester" where deleted_at is null union all select id from "SchoolClosedDay" where deleted_at is null union all select id from "AcademicEvent" where deleted_at is null union all select id from "AcademicInterruption" where deleted_at is null) x',
  );
  const ano = (await g.query("calendar.academic.year", { year: 2026 })).raw;
  assert.equal(
    cal.filter((r) => r.tipo === "fechado" && String(r.data).startsWith("2026")).length,
    ano.closedDays.length,
  );
  const pend = await check(
    "pendencias",
    `"PedagogicalOccurrence" where deleted_at is null and status in ('OPEN','FOLLOWING_UP')`,
    { tipo: "occurrences" },
  );
  assert.equal(pend.length, (await g.query("dashboard.pending", { kind: "occurrences" })).total);
  const t = performance.now();
  const all = await listar(g, "lista_pendencias");
  console.log("pendencias todas", all.total, Math.round(performance.now() - t), "ms");
  for (const kind of new Set(all.rows.map((r) => r.tipo)))
    assert.equal(
      all.rows.filter((r) => r.tipo === kind).length,
      (await g.query("dashboard.pending", { kind })).total,
    );
  const sec = await gate("SECRETARY");
  assert.ok(!(await listar(sec, "lista_pendencias")).rows.some((r) => r.area === "finance"));
  await assert.rejects(listar(g, "lista_aulas", { atrasada: true }), Feedback);
  await assert.rejects(listar(g, "lista_aulas", { de: "2026-02-30" }), Feedback);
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
