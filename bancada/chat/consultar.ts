import { norm, table, Feedback, type Gate } from "./gate.js";
import { schema } from "./reads.js";
import { today } from "./fixture.js";
import type { Result, Row } from "./contract.js";
const days = ["segunda", "terça", "quarta", "quinta", "sexta", "sábado", "domingo"];
const keys = ["MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY", "SUNDAY"];
const at = (value: Date) => value.toISOString().slice(11, 16);
const asDate = (value: Date) => value.toISOString().slice(0, 10);
const shift = (time: string) => (time < "12:00" ? "manhã" : time < "18:00" ? "tarde" : "noite");
type Params = Record<string, any>;
function check(input: Params, allowed: string[]) {
  if (Object.keys(input).some((key) => !allowed.includes(key)))
    throw new Feedback("Filtros disponíveis: " + allowed.join(", "));
}
function one(value: string, valid: string[]) {
  const k = norm(value)
    .replace(/-feira$/, "")
    .replace(/^(?:de|a|da|pela) /, "");
  const item = valid.find((x) => norm(x) === k);
  if (!item) throw new Feedback("Valores válidos: " + valid.join(", "));
  return item;
}
function semester(g: Gate, name?: string) {
  const p =
    name && !["atual", "vigente"].includes(norm(name))
      ? g.periods.find((item) => item.name === name)
      : g.current;
  if (!p) throw new Feedback("Semestres disponíveis: " + g.periods.map((p) => p.name).join(", "));
  return p;
}
async function groups(g: Gate, f: Params, slots = false) {
  check(f, [
    "semestre",
    "dia",
    "turno",
    "periodo",
    "hora",
    "estagio",
    "professor",
    "turma",
    "situacao",
    "vagas",
    "tipo",
    "formato",
    "trilha",
  ]);
  const p = semester(g, f.semestre);
  const dia = f.dia ? one(f.dia, days) : undefined;
  const turno =
    f.turno || f.periodo ? one(f.turno ?? f.periodo, ["manhã", "tarde", "noite"]) : undefined;
  const status = one(f.situacao ?? "ativa", [
    "ativa",
    "arquivada",
    "todas",
    "ACTIVE",
    "ARCHIVED",
    "ativas",
  ]);
  const search: Params = {
    semesterIds: [p.id],
    statuses:
      status === "todas"
        ? []
        : [["arquivada", "ARCHIVED"].includes(status) ? "ARCHIVED" : "ACTIVE"],
  };
  if (f.professor) search.teacherIds = [g.resolve(f.professor)];
  if (f.tipo) search.scheduleTypes = [one(f.tipo, ["REGULAR", "PERSONALIZED", "VIP"])];
  if (f.formato) search.formats = [one(f.formato, ["ONLINE", "IN_PERSON"])];
  const result = await g.query("classes.list", search);
  const estagios = new Set<string>();
  if (f.estagio) {
    const matches = new Set(
      result.rows
        .filter((c) =>
          [c.sharedStage?.internalCode, c.sharedStage?.name].some(
            (x) => norm(x) === norm(f.estagio),
          ),
        )
        .map((c) => c.sharedStageId),
    );
    if (matches.size !== 1)
      throw new Feedback(
        "Estágios: " +
          [...new Set(result.rows.map((c) => c.sharedStage?.internalCode).filter(Boolean))].join(
            ", ",
          ),
      );
    for (const id of matches) estagios.add(id);
  }
  const rows: Row[] = [];
  const id = f.turma ? g.resolve(f.turma) : undefined;
  for (const c of result.rows) {
    const vagas = Math.max(0, c.capacity - c.occupancy);
    if (
      (id && id !== c.id) ||
      (f.vagas && vagas <= 0) ||
      (estagios.size && !estagios.has(c.sharedStageId)) ||
      (f.trilha && norm(f.trilha) !== norm(c.sharedStage?.track.name))
    )
      continue;
    const matches = c.scheduleSlots
      .map((s) => ({
        dia: days[keys.indexOf(s.weekday)],
        ordem: keys.indexOf(s.weekday) + 1,
        hora: at(s.startTime),
        fim: at(s.endTime),
        turno: shift(at(s.startTime)),
      }))
      .filter(
        (s) =>
          (!dia || s.dia === dia) &&
          (!turno || s.turno === turno) &&
          (!f.hora || s.hora === f.hora),
      )
      .sort((a, b) => a.ordem - b.ordem || a.hora.localeCompare(b.hora));
    if (!matches.length && (dia || turno || f.hora || slots)) continue;
    const base = {
      turma: g.token(c.id),
      professor: c.currentTeacher ? g.token(c.currentTeacher.id) : null,
      estagio: c.sharedStage?.internalCode ?? null,
      trilha: c.sharedStage?.track.name ?? null,
      capacidade: c.capacity,
      alunos: c.occupancy,
      vagas,
      tipo: c.scheduleType,
      formato: c.format,
    };
    if (slots) for (const s of matches) rows.push({ ...base, ...s });
    else
      rows.push({
        ...base,
        dia: matches.map((s) => s.dia).join("/") || null,
        hora: matches[0]?.hora ?? null,
        turno: matches[0]?.turno ?? null,
      });
  }
  rows.sort(
    (a, b) =>
      Number(slots ? Number(a.ordem) - Number(b.ordem) : 0) ||
      String(a.hora ?? "99").localeCompare(String(b.hora ?? "99")),
  );
  return table(
    slots ? "horarios" : "turmas",
    rows,
    {
      ...f,
      semestre: p.name,
      situacao: status,
      ...(dia ? { dia } : {}),
      ...(turno ? { turno } : {}),
    },
    result.cut,
  );
}
export async function consultar(
  g: Gate,
  name: string,
  f: Params = {},
  describe = false,
): Promise<Result> {
  if (describe) {
    if (!g.access.has(name)) throw new Feedback("Use nome exato de uma consulta disponível.");
    throw new Feedback(g.access.get(name) + " " + JSON.stringify(schema(name)));
  }
  if (name === "turmas" || name === "horarios") return groups(g, f, name === "horarios");
  if (name === "matriculas") {
    check(f, ["turma", "situacao"]);
    if (!f.turma) throw new Feedback("Indique turma com o código TURMA_... retornado por turmas.");
    const situacao = one(f.situacao ?? "CURRENT", [
      "CURRENT",
      "PAUSED",
      "SCHEDULED",
      "ENDED",
      "todas",
    ]);
    const r = await g.query("classes.roster", {
      id: g.resolve(f.turma),
      situations: situacao === "todas" ? [] : [situacao],
    });
    return table(
      name,
      r.rows.map((row) => ({
        turma: f.turma,
        aluno: g.token(row.studentId),
        entrada: asDate(row.entryDate),
        saida: row.exitDate ? asDate(row.exitDate) : null,
        media: row.gradeAverage,
        frequencia: row.attendancePercent,
      })),
      { ...f, situacao },
      r.cut,
      r.total,
    );
  }
  if (name === "devedores" || name === "dashboard.overdueStudents") {
    check(f, []);
    const r = await g.query("dashboard.overdueStudents");
    return table(
      name,
      r.rows.map((row) => ({ aluno: g.token(row.id), saldo: row.balance / 100, dias: row.days })),
      { vencido: true, data: today },
    );
  }
  if (name === "aulas" || name === "chamada") {
    check(f, ["data", "turma", "semestre"]);
    if (!/^\d{4}-\d\d-\d\d$/.test(f.data)) throw new Feedback("Informe data AAAA-MM-DD.");
    const p = g.periods.find((p) => asDate(p.startDate) <= f.data && asDate(p.endDate) >= f.data);
    if (!p) return table(name, [], f);
    const classes = (
      await groups(g, { semestre: f.semestre ?? p.name, ...(f.turma ? { turma: f.turma } : {}) })
    ).rows;
    const rows: Row[] = [];
    const work = [...classes];
    await Promise.all(
      Array.from({ length: 3 }, async () => {
        while (work.length) {
          const c = work.shift()!;
          const sessions = await g.query("classes.sessions", { id: g.resolve(String(c.turma)) });
          for (const s of sessions.rows) {
            if (asDate(s.date) !== f.data || s.status === "CANCELLED") continue;
            const base = {
              turma: c.turma,
              aula: g.token(s.id),
              hora: at(s.startTime),
              fim: at(s.endTime),
              data: f.data,
            };
            if (name === "aulas") {
              rows.push(base);
              continue;
            }
            const { raw } = await g.query("attendance.sessionRoster", { sessionId: s.id });
            if (raw.session.attendanceConfirmedAt)
              for (const student of raw.entries)
                rows.push({
                  ...base,
                  aluno: g.token(student.studentId),
                  presenca: student.committedStatus,
                });
          }
        }
      }),
    );
    return table(
      name,
      rows.sort((a, b) => String(a.hora).localeCompare(String(b.hora))),
      f,
    );
  }
  const result = await g.query(name, f);
  let rows = result.rows.map((item) => g.flatten(item));
  if (name === "students.list")
    rows = result.rows.map((row) => ({
      aluno: g.token(row.id),
      situacao: row.status,
      turma: row.enrollment?.classId ? g.token(row.enrollment.classId) : null,
      menor: row.isMinor,
      bolsista: row.isScholarshipStudent,
    }));
  if (name === "classes.roster")
    rows = result.rows.map((row) => ({
      aluno: g.token(row.studentId),
      entrada: asDate(row.entryDate),
      saida: row.exitDate ? asDate(row.exitDate) : null,
      media: row.gradeAverage,
      frequencia: row.attendancePercent,
    }));
  if (name === "admissions.list")
    rows = result.rows.map((row) => ({
      interessado: g.token(row.id),
      situacao: row.status,
      fila: !!row.allocationPendingAt && row.status === "WAITING",
      estagio: row.stage?.internalCode ?? null,
      origem: row.source,
      formato: row.format,
      tipo: row.scheduleType,
    }));
  if (name === "finance.installments")
    rows = result.rows.map((row) => ({
      pagador: g.token(row.payer.id),
      vencimento: row.dueDate ?? null,
      situacao: row.status ?? null,
      previsto: row.expectedAmountCents == null ? null : row.expectedAmountCents / 100,
      saldo: row.collectibleBalanceCents / 100,
      parcelas: row.installmentCount ?? 1,
    }));
  if (name === "calendar.academic.year")
    rows = result.raw.closedDays
      .map((d) => ({ data: asDate(d.date), tipo: "fechado" }))
      .concat(
        result.raw.periods.map((p) => ({
          tipo: "semestre",
          semestre: p.name,
          inicio: asDate(p.startDate),
          fim: asDate(p.endDate),
        })),
        result.raw.events.map((e) => ({
          tipo: "evento",
          inicio: asDate(e.startsAt),
          fim: asDate(e.endsAt),
        })),
        result.raw.interruptions.map((i) => ({
          tipo: i.kind,
          inicio: asDate(i.fromDate),
          fim: asDate(i.throughDate),
        })),
      );
  return table(name, rows, f, result.cut, result.cut ? result.total : rows.length);
}
