import type { StagePlanTarget } from "@lazuli/validators";
import { planningBand } from "@lazuli/domain";
import { planningContexts, readPlanning } from "../stage-planning/read.js";
import type { RecordContext } from "../class-records/data.js";

const DAY_MS = 86_400_000;
const DATE_LENGTH = 10;
export const HOME_WINDOW_DAYS = 7;
export const shiftHomeDate = (date: string, days: number): string =>
  new Date(new Date(date).getTime() + days * DAY_MS).toISOString().slice(0, DATE_LENGTH);

type Planning = Awaited<ReturnType<typeof readPlanning>>;
type PlanningNotice = {
  id: string;
  className: string;
  studentName: string | null;
  href: string;
};
type PacingNotice = PlanningNotice & {
  basis: "STEP" | "PAGE";
  reference: string | null;
  actual: number;
  expected: number;
  plannedOn: string;
  lastRecordedOn: string;
};
export type HomePlanning = {
  exams: Array<PlanningNotice & { title: string; date: string }>;
  pacing: PacingNotice[];
  unconfiguredPlans: number;
  missingPlans: PlanningNotice[];
};

export async function homePlanning(
  context: RecordContext,
  { currentClassIds, today }: { currentClassIds: Set<string>; today: string },
): Promise<HomePlanning> {
  const contexts = await planningContexts(context);
  const groups = contexts.filter((row) => currentClassIds.has(row.id));
  const targets: StagePlanTarget[] = groups.flatMap((row) =>
    row.scheduleType === "PERSONALIZED"
      ? row.students
          .filter((student) => !student.historical && student.startOn <= today)
          .map((student) => ({ classId: row.id, progressId: student.progressId }))
      : [{ classId: row.id }],
  );
  const plans = await Promise.all(targets.map((target) => readPlanning(context, target)));
  const missingPlans = plans
    .filter((data) => !data.plan)
    .map((data) => ({
      id: data.scope.progressId ?? data.scope.class.id,
      className: data.scope.class.name,
      studentName: data.scope.student?.fullName ?? null,
      href: planningHref(data),
    }));
  const through = shiftHomeDate(today, HOME_WINDOW_DAYS);
  return {
    exams: plans
      .flatMap((data) =>
        (data.plan?.items ?? [])
          .filter(
            (item) =>
              item.kind === "ASSESSMENT" && item.plannedOn >= today && item.plannedOn <= through,
          )
          .map((item) => ({
            id: item.id,
            title: item.title,
            date: item.plannedOn,
            className: data.scope.class.name,
            studentName: data.scope.student?.fullName ?? null,
            href: planningHref(data, item.id),
          })),
      )
      .toSorted(
        (left, right) =>
          left.date.localeCompare(right.date) ||
          left.className.localeCompare(right.className, "pt-BR"),
      ),
    pacing: plans.flatMap((data) => pacingNotice(data, today)),
    unconfiguredPlans: missingPlans.length,
    missingPlans,
  };
}

function planningHref(data: Planning, itemId?: string): string {
  const path = data.scope.student
    ? `/professor/alunos/${data.scope.student.id}?secao=planejamento`
    : `/professor/turmas/${data.scope.class.id}?secao=planejamento`;
  const params = new URLSearchParams();
  if (itemId) params.set("item", itemId);
  if (data.scope.progressId) params.set("percurso", data.scope.progressId);
  return params.size > 0 ? `${path}&${params.toString()}` : path;
}

function pacingNotice(data: Planning, today: string): PacingNotice[] {
  const cutoff = shiftHomeDate(today, -HOME_WINDOW_DAYS);
  const step = stepPacingNotice(data, { today, cutoff });
  if (step !== null) return step;
  return pagePacingNotices(data, cutoff);
}

function stepPacingNotice(
  data: Planning,
  { today, cutoff }: { today: string; cutoff: string },
): PacingNotice[] | null {
  const latest = data.records[0];
  if (latest?.content.planItemId) {
    const band = planningBand(data.plan?.items ?? [], {
      date: today,
      actualItemId: latest.content.planItemId,
    });
    if (band.actual >= 0) {
      if (band.position !== "BEHIND") return [];
      const target = stepTarget(band.items, { cutoff, actual: band.actual });
      if (!target) return [];
      return [
        {
          id: `${data.plan!.id}:steps`,
          basis: "STEP",
          className: data.scope.class.name,
          studentName: data.scope.student?.fullName ?? null,
          reference: target.item.title,
          actual: band.actual + 1,
          expected: target.index + 1,
          plannedOn: target.item.plannedOn,
          lastRecordedOn: latest.date,
          href: planningHref(data, target.item.id),
        },
      ];
    }
  }
  return null;
}

type BandItem = NonNullable<Planning["plan"]>["items"][number];
function stepTarget(
  items: BandItem[],
  { cutoff, actual }: { cutoff: string; actual: number },
): { item: BandItem; index: number } | null {
  const index = items.findLastIndex((item) => item.plannedOn <= cutoff);
  const item = items[index];
  return item && index > actual ? { item, index } : null;
}

function pagePacingNotices(data: Planning, cutoff: string): PacingNotice[] {
  const due = (data.plan?.items ?? []).filter(
    (item) =>
      item.kind !== "ASSESSMENT" &&
      item.plannedOn <= cutoff &&
      (item.pageTo ?? item.pageFrom) !== null,
  );
  const references = [
    ...new Set(due.map((item) => item.reference?.trim().toLocaleLowerCase("pt-BR") ?? "")),
  ];
  return references.flatMap<PacingNotice>((reference) => {
    const items = due.filter(
      (item) => (item.reference?.trim().toLocaleLowerCase("pt-BR") ?? "") === reference,
    );
    const latest = data.records.find(
      (row) =>
        (row.content.reference?.trim().toLocaleLowerCase("pt-BR") ?? "") === reference &&
        (row.content.pageTo ?? row.content.pageFrom) !== null,
    );
    // Missing evidence is not evidence that a class is behind.
    if (!latest) return [];
    const actual = latest.content.pageTo ?? latest.content.pageFrom!;
    const unReached = items.filter((item) => (item.pageTo ?? item.pageFrom!) > actual);
    if (unReached.length === 0) return [];
    const target = unReached.toSorted(
      (left, right) => (right.pageTo ?? right.pageFrom!) - (left.pageTo ?? left.pageFrom!),
    )[0]!;
    const expected = target.pageTo ?? target.pageFrom!;
    return [
      {
        id: `${data.plan!.id}:${reference}`,
        basis: "PAGE",
        className: data.scope.class.name,
        studentName: data.scope.student?.fullName ?? null,
        reference: target.reference,
        actual,
        expected,
        plannedOn: target.plannedOn,
        lastRecordedOn: latest.date,
        href: planningHref(data, target.id),
      },
    ];
  });
}
