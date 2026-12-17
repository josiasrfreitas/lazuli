import { saoPauloDateOnly } from "@lazuli/domain";
import type { Context } from "../trpc/context.js";

type AgeGroupId = "children" | "teens" | "adults" | "unknown";
type AgeGroup = { id: AgeGroupId; label: string; count: number };
const DATE_ONLY_LENGTH = 10;
const YEAR_LENGTH = 4;
const MONTH_DAY_START = 5;
const AGE_BANDS: readonly { id: AgeGroupId; label: string; maximum: number }[] = [
  { id: "children", label: "Crianças", maximum: 11 },
  { id: "teens", label: "Adolescentes", maximum: 17 },
  { id: "adults", label: "Adultos", maximum: Infinity },
];

const unknownAge = { id: "unknown", label: "Não informada" } as const;
export function studentAge(birthDate: Date | null, today: string): number | null {
  const birth = birthDate?.toISOString().slice(0, DATE_ONLY_LENGTH);
  return birth && birth <= today
    ? Number(today.slice(0, YEAR_LENGTH)) -
        Number(birth.slice(0, YEAR_LENGTH)) -
        Number(today.slice(MONTH_DAY_START) < birth.slice(MONTH_DAY_START))
    : null;
}

export function ageBand(age: number | null): Pick<AgeGroup, "id" | "label"> {
  return age === null ? unknownAge : AGE_BANDS.find((band) => age <= band.maximum)!;
}

const activeStudents = { deletedAt: null, status: "ACTIVE" } as const;

export function countActiveStudents(database: Context["db"]): Promise<number> {
  return database.student.count({ where: activeStudents });
}

export async function readStudentAges(
  database: Context["db"],
  now: Date,
): Promise<{ total: number; groups: AgeGroup[] }> {
  const today = saoPauloDateOnly(now);
  const rows = await database.student.groupBy({
    by: ["birthDate"],
    where: activeStudents,
    _count: { _all: true },
  });
  const groups: AgeGroup[] = [
    ...AGE_BANDS.map(({ id, label }) => ({ id, label, count: 0 })),
    { ...unknownAge, count: 0 },
  ];
  let total = 0;
  for (const row of rows) {
    const { id } = ageBand(studentAge(row.birthDate, today));
    groups.find((group) => group.id === id)!.count += row._count._all;
    total += row._count._all;
  }
  return { total, groups };
}

/** Cohort conversion: leads created in the selected month that now have a student link. */
export async function readLeadConversion(
  database: Context["db"],
  { month, through }: { month: string; through: string },
): Promise<{ month: string; leads: number; converted: number }> {
  const rows = await database.admissionCandidate.findMany({
    where: {
      deletedAt: null,
      createdAt: {
        gte: new Date(`${month}-01T00:00:00-03:00`),
        lte: new Date(`${through}T23:59:59.999-03:00`),
      },
    },
    select: { student: { select: { deletedAt: true } } },
  });
  return {
    month,
    leads: rows.length,
    converted: rows.filter((row) => row.student !== null && row.student.deletedAt === null).length,
  };
}
