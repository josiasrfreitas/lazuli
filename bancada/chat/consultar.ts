import { matriculados } from "./estados.js";
import { schemas as columns, descricoes, consultList } from "./analises.js";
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
  const invalid = Object.keys(input).filter((key) => !allowed.includes(key));
  if (invalid.length)
    throw new Feedback(
      "Filtro desconhecido: " + invalid.join(", ") + ". Filtros disponíveis: " + allowed.join(", "),
    );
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
  if ("hora" in f) {
    const time = /^([01]?\d|2[0-3])(?:h(?:([0-5]\d))?|:([0-5]\d))?$/i.exec(String(f.hora).trim());
    if (!time) throw new Feedback("Hora inválida. Use HH:mm.");
    f = { ...f, hora: time[1].padStart(2, "0") + ":" + (time[2] ?? time[3] ?? "00") };
  }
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
  const tracks = [...new Set(result.rows.map((c) => c.sharedStage?.track.name).filter(Boolean))];
  if (f.trilha && tracks.length && !tracks.some((t) => norm(t) === norm(f.trilha))) {
    const matches = tracks.filter((t) =>
      norm(t)
        .split(/[^a-z0-9]+/)
        .includes(norm(f.trilha)),
    );
    if (matches.length === 1) f = { ...f, trilha: matches[0] };
    else
      throw new Feedback(
        "Trilha desconhecida. Opções: " +
          tracks.join(", ") +
          ". Para o nível use estagio com o nome completo ou código.",
      );
  }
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
    if (!matches.size) {
      for (const c of result.rows) {
        if (
          c.sharedStageId &&
          norm(c.sharedStage?.name)
            .split(/[^a-z0-9]+/)
            .includes(norm(f.estagio))
        )
          matches.add(c.sharedStageId);
      }
    }
    if (!matches.size)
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
      nivel: c.sharedStage?.name ?? null,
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
  if (name === "calendar.academic") name = "calendar.academic.year";
  if (name.startsWith("lista_")) {
    const lists = descricoes(g);
    if (!Object.hasOwn(lists, name))
      throw new Feedback("Nome inválido. Listas disponíveis: " + Object.keys(lists).join(", "));
    if (describe)
      throw new Feedback(
        lists[name] +
          " Use de e ate inclusivos ou igualdade em coluna. " +
          JSON.stringify(columns[name]),
      );
    return consultList(g, name, f);
  }
  const school =
    "semestre (AAAA.N), dia (" +
    days.join(", ") +
    "), turno (manhã, tarde ou noite), hora (HH:mm), estagio, trilha, professor ou turma por referência, situacao (ativa, arquivada, todas), tipo (REGULAR, VIP, PERSONALIZED), formato (ONLINE, IN_PERSON), vagas (booleano)";
  const direct = new Map([
    ["turmas", school],
    ["horarios", school],
    ["matriculas", "turma obrigatória e situacao (CURRENT, PAUSED, SCHEDULED, ENDED, todas)"],
    ["aulas", "data AAAA-MM-DD obrigatória, turma opcional"],
    ["chamada", "data AAAA-MM-DD obrigatória, turma opcional"],
    ["rematriculas", "semestre de destino AAAA.N"],
    ["contatos", "alunos: lista de referências ALUNO_..."],
  ]);
  if (g.access.has("dashboard.overdueStudents"))
    direct.set("devedores", "Sem filtros. Uma linha por aluno, saldo_reais vencido.");
  if (g.access.has("finance.listContracts"))
    direct.set(
      "contratos",
      "Término contratual por endsOn. fimDe e fimAte em AAAA-MM-DD inclusivos, semEncerramentoAntecipado booleano. Sem filtros, todos os contratos da tela.",
    );
  if (describe) {
    if (direct.has(name)) throw new Feedback("Filtros de " + name + ": " + direct.get(name));
    if (!g.access.has(name))
      throw new Feedback("Nome desconhecido. Confira o nome completo no índice.");
    throw new Feedback(g.access.get(name) + " " + JSON.stringify(schema(name)));
  }
  if (name === "turmas" || name === "horarios") return groups(g, f, name === "horarios");
  if (name === "rematriculas") {
    check(f, ["semestre"]);
    const p = semester(
      g,
      f.semestre ?? g.periods.filter((p) => p.startDate > new Date(today)).at(-1)?.name,
    );
    const { raw } = await g.query("semesterOrganization.detail", { semesterId: p.id });
    const active = await matriculados(g);
    return table(
      name,
      raw.placements
        .filter((row) => row.mode !== "ENTRY")
        .map((row) => ({
          aluno: g.token(row.studentId),
          origem: row.sourceClassId ? g.token(row.sourceClassId) : null,
          modo: row.mode,
          matriculado: active.has(g.token(row.studentId)),
          tem_proposta: true,
          resposta: row.publishedAt ? "aceita" : row.declinedAt ? "recusada" : "sem resposta",
          publicada: !!row.publishedAt,
          recusada: !!row.declinedAt,
          estagio: row.stageCode,
        })),
      { semestre: p.name },
    );
  }
  if (name === "contatos") {
    check(f, ["alunos"]);
    if (!Array.isArray(f.alunos) || f.alunos.length > 50 || !f.alunos.length)
      throw new Feedback("Informe até 50 referências de alunos em alunos.");
    const rows = [];
    for (const aluno of f.alunos) {
      const { raw } = await g.query("students.byId", { id: g.resolve(aluno) });
      const { contact, guardian } = raw;
      const phone = (obj: any, key: string) => g.safeCell(key, obj?.[key]) ?? null;
      rows.push({
        aluno,
        telefone: phone(contact, "phone"),
        email: phone(contact, "email"),
        cpf: phone(contact, "cpf"),
        documento: phone(contact, "documentNumber"),
        responsavel: guardian ? g.token(guardian.id) : null,
        parentesco: ["mae", "pai", "avo", "tia", "tio", "irma", "irmao"].includes(
          norm(guardian?.relationship),
        )
          ? guardian.relationship
          : null,
        telefone_responsavel: phone(guardian, "phone"),
        email_responsavel: phone(guardian, "email"),
        documento_responsavel: phone(guardian, "documentNumber"),
      });
    }
    return table(name, rows, f);
  }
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
      r.rows.map((row) => ({
        aluno: g.token(row.id),
        saldo_reais: row.balance / 100,
        dias: row.days,
      })),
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
  if (name === "contratos") {
    check(f, ["fimDe", "fimAte", "semEncerramentoAntecipado"]);
    for (const k of ["fimDe", "fimAte"])
      if (
        k in f &&
        (!/^\d{4}-\d{2}-\d{2}$/.test(f[k]) ||
          !Number.isFinite(Date.parse(f[k])) ||
          asDate(new Date(f[k])) !== f[k])
      )
        throw new Feedback("Data inválida em " + k + ". Use AAAA-MM-DD.");
    if (
      f.fimDe > f.fimAte ||
      ("semEncerramentoAntecipado" in f && typeof f.semEncerramentoAntecipado !== "boolean")
    )
      throw new Feedback("Confira o intervalo de término e o filtro booleano.");
    const all = await g.query("finance.listContracts", {});
    if (all.cut || all.rows.length !== all.total)
      throw new Feedback("Contratos incompletos. Não informe um total.");
    const rows = all.rows
      .map((c) => {
        if (!c.endsOn || !c.status)
          throw new Feedback("Contrato sem data de término ou situação. Não informe um total.");
        return {
          contrato: g.token(c.id),
          aluno: g.token(c.student.id),
          pagador: c.payer ? g.token(c.payer.id) : null,
          inicio: c.startsOn,
          fim: c.endsOn,
          mes_fim: c.endsOn.slice(0, 7),
          encerrado_antecipadamente: c.status === "CANCELADO",
        };
      })
      .filter(
        (c) =>
          (!f.fimDe || c.fim >= f.fimDe) &&
          (!f.fimAte || c.fim <= f.fimAte) &&
          (!f.semEncerramentoAntecipado || !c.encerrado_antecipadamente),
      );
    return table(name, rows, { ...f, data: "fim contratual (endsOn)" });
  }
  if (name === "finance.listContracts" && (f.materialState || f.followUp) && !f.grouped)
    throw new Feedback("materialState e followUp exigem grouped:true.");
  const result = await g.query(name, f);
  if (name === "finance.listContracts") {
    if (
      !f.grouped &&
      result.rows.some(
        (r) =>
          (f.startsFrom && !(r.endsOn >= f.startsFrom)) || (f.endsTo && !(r.startsOn <= f.endsTo)),
      )
    )
      throw new Feedback("Intervalo de vigência não confirmado. Para término use contratos.");
    f = {
      ...f,
      criterio:
        "Vigência sobreposta: endsOn >= startsFrom e startsOn <= endsTo. Para término use contratos.",
    };
  }
  if (name === "finance.contractClosings")
    f = { ...f, data: "Assinatura (agreedOn). Para vencimentos use contratos." };

  let rows = result.rows.map((item) => g.flatten(item));
  if (name === "finance.contractClosings")
    for (const r of result.rows)
      for (const m of r.months ?? []) {
        m.assinados = m.count;
        delete m.count;
      }
  if (name === "students.list")
    rows = result.rows.map((row) => ({
      aluno: g.token(row.id),
      situacao: row.status,
      turma: row.enrollment?.classId ? g.token(row.enrollment.classId) : null,
      menor: row.isMinor,
      bolsista: row.isScholarshipStudent,
      telefone: g.safeCell("phone", row.phone) ?? null,
      professor: g.safeCell("teacherName", row.enrollment?.teacherName) ?? null,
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
      previsto_reais: row.expectedAmountCents == null ? null : row.expectedAmountCents / 100,
      saldo_reais: row.collectibleBalanceCents / 100,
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
  return nested(
    g,
    table(name, rows, f, result.cut, result.cut ? result.total : rows.length),
    result.rows,
    result.raw,
  );
}

// Keep every nested collection queryable. Join on linha / linha_pai even when a screen has no id.
export function nested(g: Gate, root: Result, source: any[], envelope: any) {
  const collections = new Map<string, Row[]>();
  function visit(item: any, path: string, parent: Row) {
    if (!item || typeof item !== "object" || item instanceof Date) return;
    for (const [key, value] of Object.entries(item)) {
      if (
        /file|proof|photo|attachment|download|payload|document|freeText|notes|metadata/i.test(key)
      )
        continue;
      const next = path + "." + key;
      if (Array.isArray(value)) {
        const output = collections.get(next) ?? [];
        collections.set(next, output);
        for (const child of value) {
          const fields = g.flatten(child);
          const row: Row = { ...fields, linha: output.length + 1, linha_pai: parent.linha ?? null };
          for (const [k, v] of Object.entries(parent))
            if (
              (/id$/i.test(k) || ["aluno", "professor", "turma", "pagador", "aula"].includes(k)) &&
              typeof v === "string"
            )
              row["pai_" + k] = v;
          output.push(row);
          visit(child, next, row);
        }
      } else visit(value, next, parent);
    }
  }
  source.forEach((item, i) => visit(item, root.name, { ...root.rows[i], linha: i + 1 }));
  if (
    !Array.isArray(envelope) &&
    envelope !== source[0] &&
    envelope &&
    typeof envelope === "object"
  ) {
    const { rows, groups, items, results, ...rest } = envelope;
    visit(rest, root.name, {});
  }
  if (collections.size) {
    root.rows.forEach((r, i) => {
      r.linha = i + 1;
    });
    root.columns.push({ name: "linha", type: "number" });
    root.children = [...collections].map(([name, rows]) =>
      table(name, rows, root.filters, root.cut),
    );
  }
  return root;
}
