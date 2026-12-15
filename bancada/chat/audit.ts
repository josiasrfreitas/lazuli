import { fixture, shutdown, today } from "./fixture.js";
// Only fixture keys for inputs. All observations come through the actual gate.
try {
  const db: any = await fixture();
  const { gate } = await import("./gate.js");
  const { schema } = await import("./reads.js");
  const { consultar } = await import("./consultar.js");
  const g = await gate();
  const samples: Record<string, any> = {
    from: "2026-12-01",
    to: "2026-12-31",
    through: "2026-12-07",
    query: "ana",
    year: 2026,
    date: today,
    week: today,
    semesterId: g.current?.id,
    periodId: g.current?.id,
    months: 3,
    page: 1,
    pageSize: 20,
    format: "IN_PERSON",
    scheduleType: "REGULAR",
  };
  for (const [key, table] of Object.entries({
    student: "student",
    session: "classSession",
    class: "class",
    stage: "stage",
    candidate: "admissionCandidate",
    scheduleSlot: "classScheduleSlot",
    enrollment: "enrollment",
    progress: "pedagogicalProgress",
    installment: "installment",
    order: "order",
    contract: "contract",
    placement: "semesterPlacement",
    program: "teachingProgram",
    appointment: "pedagogicalAppointment",
    occurrence: "pedagogicalOccurrence",
    intervention: "pedagogicalIntervention",
  })) {
    samples[key + "Id"] = (await db[table].findFirst({ select: { id: true } }))?.id;
  }
  samples.classSessionId = samples.sessionId;
  samples.teacherId = (await db.teacherProfile.findFirst({ select: { userId: true } }))?.userId;
  const session = await db.classSession.findFirst({
    where: { deletedAt: null, scheduleSlotId: { not: null }, date: { lte: new Date(today) } },
    select: { id: true, classId: true, date: true, scheduleSlotId: true },
  });
  samples.candidateId = (
    await db.admissionCandidate.findFirst({
      where: {
        deletedAt: null,
        status: "WAITING",
        format: { not: null },
        scheduleType: { not: null },
      },
      select: { id: true },
    })
  )?.id;
  samples.orderId = (
    await db.order.findFirst({
      where: { deletedAt: null, contractId: { not: null } },
      select: { id: true },
    })
  )?.id;
  const ids: Record<string, string> = {
    students: "student",
    teachers: "teacher",
    classes: "class",
    admissions: "candidate",
    teachingPrograms: "program",
    semesterOrganization: "placement",
    appointments: "appointment",
    occurrences: "occurrence",
    interventions: "intervention",
  };
  const nested: string[] = [],
    blank: string[] = [],
    empty: string[] = [],
    errors: string[] = [],
    blankChild: string[] = [];
  for (const name of g.access.keys()) {
    const s: any = schema(name),
      f: Record<string, unknown> = {};
    const id = samples[ids[name.split(".")[0]] + "Id"];
    for (const key of s.required ?? [])
      f[key] =
        key === "id"
          ? id
          : key === "ids"
            ? [id ?? samples.studentId]
            : (samples[key] ?? s.properties[key]?.enum?.[0]);
    if (name === "occurrences.roster") f.id = session.id;
    if (name === "admissions.guests")
      Object.assign(f, {
        classId: session.classId,
        date: session.date.toISOString().slice(0, 10),
        scheduleSlotId: null,
        classSessionId: session.id,
      });
    if (name === "finance.treatmentInstallments") f.studentId = samples.studentId;
    if (name === "finance.installments") f.view = "overdue";
    try {
      const r = await consultar(g, name, f);
      if (r.children?.length) nested.push(name);
      const noValues = (rows: any[]) =>
        rows.length > 0 &&
        rows.every((row) =>
          Object.entries(row).every(
            ([k, v]) => k.startsWith("linha") || k.startsWith("pai_") || v == null || v === "",
          ),
        );
      if (!r.rows.length) empty.push(name);
      if (noValues(r.rows)) blank.push(name);
      for (const child of r.children ?? []) if (noValues(child.rows)) blankChild.push(child.name);
    } catch (e: any) {
      errors.push(
        name +
          " " +
          (e.code ?? e.name) +
          " " +
          (s.required ?? []).join(",") +
          " " +
          (e.cause?.issues ?? []).map((i: any) => i.path.join(".") + ":" + i.code),
      );
    }
  }
  console.log({
    total: g.access.size,
    nested: nested.length,
    empty: empty.length,
    blank,
    blankChild,
    errors,
  });
} finally {
  await shutdown();
}
