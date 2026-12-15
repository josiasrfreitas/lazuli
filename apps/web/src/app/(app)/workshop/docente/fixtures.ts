import { calculateStudentHealth } from "@lazuli/domain";
import { mondayOf, shift, weekdayOf, minutesOf } from "./format";
import {
  mean,
  NOW,
  TODAY,
  type ClassRow,
  type ClassType,
  type HeldLesson,
  type Lesson,
  type Occurrence,
  type PastClass,
  type Scenario,
  type Slot,
  type Student,
  type Teacher,
} from "./model";

/** Invented names only; the seed makes every visit show the same people. */
const FIRST =
  "Alice Bento Clara Davi Elisa Fábio Gabriela Hugo Iara Joaquim Karina Leandro Manuela Nícolas Olívia Paulo Quésia Rafael Sofia Tomás Úrsula Vicente Yasmin Zeca Aline Breno Cecília Diego Estela Felipe Giovana Henrique Isadora Jonas Lívia Mateus Noemi Otávio Priscila Renan".split(
    " ",
  );
const LAST =
  "Amaral Bastos Campelo Dantas Esteves Farias Guedes Holanda Izidoro Jardim Lacerda Macedo Nogueira Ornelas Peixoto Queiroga Rezende Sampaio Tavares Uchoa".split(
    " ",
  );
const TITLES = [
  "Não entregou a tarefa da Unit 6",
  "Conversou em português durante a atividade oral",
  "Chegou 30 minutos depois do início",
  "Dificuldade para acompanhar o listening",
  "Saiu antes do fim da aula",
  "Não trouxe o livro por três aulas",
];
const SEMESTER_START = "2026-09-01";
const HORIZON_DAYS = 14;

type Care = "bem" | "atencao" | "grave";
type Plan = {
  type?: ClassType;
  stages: string[];
  slots: Slot[];
  size: number;
  /** Last lessons without a confirmed call. */
  pending?: number;
  /** Units graded: 0, 1 or 2; `half` leaves part of the class without the last grade. */
  graded?: 0 | 1 | 2;
  half?: boolean;
  base?: number;
  care?: Care[];
  since?: string;
};

function random(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d_2b_79_f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4_294_967_296;
  };
}

function nameAt(index: number): string {
  const first = FIRST[index % FIRST.length] ?? "";
  const middle = LAST[(index * 3 + 5) % LAST.length] ?? "";
  const last = LAST[(index * 7 + Math.floor(index / FIRST.length) * 3) % LAST.length] ?? "";
  return middle === last ? `${first} ${last}` : `${first} ${middle} ${last}`;
}

function lessonsBetween(
  classId: string,
  slots: Slot[],
  { from, through }: { from: string; through: string },
): Lesson[] {
  const result: Lesson[] = [];
  for (let date = from; date <= through; date = shift(date, 1))
    for (const slot of slots)
      if (slot.weekday === weekdayOf(date))
        result.push({ classId, date, start: slot.start, end: slot.end });
  return result;
}

const ABSENCE: Record<Care, number> = { bem: 0.05, atencao: 0.2, grave: 0.4 };
const GRADE_SHIFT: Record<Care, number> = { bem: 6, atencao: -10, grave: -24 };

function studentFor(
  plan: Plan,
  input: { classId: string; index: number; position: number; held: number },
): { student: Student; occurrences: Occurrence[] } {
  const { classId, index, position, held } = input;
  const draw = random(index * 97 + 11);
  const care = plan.care?.[position] ?? "bem";
  const absent = Math.min(
    held,
    Math.round(held * ABSENCE[care] + (draw() - 0.5) * (held > 6 ? 1.6 : 0)),
  );
  const grade = (): number =>
    Math.round(
      Math.min(98, Math.max(28, (plan.base ?? 80) + GRADE_SHIFT[care] + (draw() - 0.5) * 14)),
    );
  const graded = plan.graded ?? 0;
  const missing = plan.half && position % 3 === 1;
  const units: Student["units"] = [
    graded > 0 ? grade() : null,
    graded > 1 && !missing ? grade() : null,
  ];
  const count = care === "grave" ? 2 : care === "atencao" && draw() > 0.45 ? 1 : 0;
  const id = `aluno-${index}`;
  const name = nameAt(index);
  const occurrences: Occurrence[] = Array.from({ length: held > 0 ? count : 0 }, (_, turn) => ({
    id: `${id}-${turn}`,
    studentId: id,
    studentName: name,
    title: TITLES[(index + turn) % TITLES.length] ?? "",
    date: shift(TODAY, -3 - ((index * 5 + turn * 11) % 30)),
    open: turn === 0 || draw() > 0.5,
    accompanied: turn === 1 || draw() > 0.6,
  }));
  const grades = units.filter((value) => value !== null);
  const health = calculateStudentHealth({
    attendancePercent: held > 0 ? 1 - absent / held : null,
    grades,
    heldSessions: held,
    occurrenceCount: occurrences.length,
    accompaniedOccurrences: occurrences.filter((row) => row.accompanied).length,
  });
  return {
    occurrences,
    student: {
      id,
      name,
      classId,
      score: health.score,
      level: health.level,
      units,
      grade: mean(units),
      held,
      absent,
      openOccurrences: occurrences.filter((row) => row.open).length,
      unattended: occurrences.filter((row) => row.open && !row.accompanied).length,
    },
  };
}

function build(plans: Plan[]): { classes: ClassRow[]; occurrences: Occurrence[] } {
  let people = 0;
  const occurrences: Occurrence[] = [];
  const classes = plans.map((plan, order): ClassRow => {
    const id = `turma-${order + 1}`;
    const past = lessonsBetween(id, plan.slots, {
      from: plan.since ?? SEMESTER_START,
      through: TODAY,
    }).filter((lesson) => lesson.date < TODAY || lesson.end <= NOW);
    const lessons: HeldLesson[] = past.map((lesson, index) => ({
      ...lesson,
      confirmed: index < past.length - (plan.pending ?? 0),
    }));
    const held = lessons.filter((lesson) => lesson.confirmed).length;
    const students = Array.from({ length: plan.size }, (_, position) => {
      const built = studentFor(plan, { classId: id, index: people++, position, held });
      occurrences.push(...built.occurrences);
      return built.student;
    });
    const seats = held * students.length;
    const next = lessonsBetween(id, plan.slots, {
      from: TODAY,
      through: shift(TODAY, HORIZON_DAYS),
    }).find((lesson) => lesson.date > TODAY || lesson.end > NOW);
    return {
      id,
      type: plan.type ?? "REGULAR",
      stages: plan.stages,
      slots: plan.slots,
      students,
      lessons,
      next: next ?? null,
      score: mean(students.map((student) => student.score)),
      grade: mean(students.map((student) => student.grade)),
      units: [
        mean(students.map((student) => student.units[0])),
        mean(students.map((student) => student.units[1])),
      ],
      absence:
        seats > 0
          ? (students.reduce((sum, student) => sum + student.absent, 0) / seats) * 100
          : null,
    };
  });
  return {
    classes,
    occurrences: occurrences.toSorted((left, right) => right.date.localeCompare(left.date)),
  };
}

const at = (weekdays: number[], start: string, end: string): Slot[] =>
  weekdays.map((weekday) => ({ weekday, start, end }));

const PLANS: Record<Exclude<Scenario, "desligado" | "carregando">, Plan[]> = {
  novo: [
    {
      stages: ["Kids 3"],
      slots: at([6], "10:00", "12:00"),
      size: 9,
      pending: 1,
      since: "2026-12-12",
    },
    {
      stages: ["Teens 1"],
      slots: at([6], "08:00", "10:00"),
      size: 9,
      pending: 1,
      since: "2026-12-12",
    },
  ],
  normal: [
    {
      stages: ["Connect 2"],
      slots: at([2, 4], "19:00", "20:30"),
      size: 12,
      graded: 2,
      base: 80,
      care: ["atencao"],
    },
    {
      stages: ["Teens 1"],
      slots: at([1, 3], "14:00", "15:30"),
      size: 10,
      graded: 2,
      base: 76,
      care: ["bem", "atencao", "bem", "atencao"],
    },
    { stages: ["Kids 3"], slots: at([1, 3], "16:00", "17:00"), size: 9, graded: 1, base: 88 },
    {
      stages: ["Connect 4"],
      slots: at([6], "08:30", "11:30"),
      size: 8,
      graded: 2,
      base: 74,
      care: ["atencao", "bem", "grave"],
      pending: 1,
    },
    {
      type: "VIP",
      stages: ["Conversation"],
      slots: at([5], "18:00", "19:30"),
      size: 1,
      graded: 1,
      base: 84,
    },
  ],
  pendencias: [
    {
      stages: ["Teens 2"],
      slots: at([2, 4], "14:00", "15:30"),
      size: 13,
      graded: 2,
      half: true,
      base: 66,
      pending: 3,
      care: ["grave", "atencao", "grave", "bem", "atencao", "grave", "atencao"],
    },
    {
      stages: ["Connect 1"],
      slots: at([1, 3], "19:00", "20:30"),
      size: 11,
      graded: 1,
      base: 70,
      pending: 2,
      care: ["atencao", "grave", "bem", "atencao", "atencao"],
    },
    {
      stages: ["Kids 5"],
      slots: at([5], "15:00", "17:00"),
      size: 8,
      graded: 0,
      pending: 1,
      care: ["bem", "atencao"],
    },
    {
      stages: ["Connect 3"],
      slots: at([6], "08:00", "11:00"),
      size: 10,
      graded: 2,
      base: 82,
      care: ["atencao"],
    },
  ],
  cheio: [
    { stages: ["Kids 1"], slots: at([1, 3], "08:00", "09:00"), size: 8, graded: 1, base: 88 },
    {
      stages: ["Kids 3"],
      slots: at([1, 3], "09:30", "10:30"),
      size: 9,
      graded: 2,
      base: 84,
      care: ["atencao"],
    },
    { stages: ["Kids 5"], slots: at([2, 4], "08:00", "09:00"), size: 8, graded: 2, base: 80 },
    {
      stages: ["Teens 1"],
      slots: at([1, 3], "14:00", "15:30"),
      size: 10,
      graded: 2,
      base: 72,
      care: ["grave", "atencao", "atencao"],
      pending: 1,
    },
    {
      stages: ["Teens 2"],
      slots: at([2, 4], "14:00", "15:30"),
      size: 9,
      graded: 2,
      base: 76,
      care: ["atencao"],
    },
    { stages: ["Teens 4"], slots: at([2, 4], "16:00", "17:30"), size: 7, graded: 1, base: 79 },
    {
      stages: ["Connect 1"],
      slots: at([1, 3], "19:00", "20:30"),
      size: 10,
      graded: 2,
      base: 70,
      care: ["atencao", "grave", "bem", "grave"],
      pending: 2,
    },
    { stages: ["Connect 2"], slots: at([2, 4], "19:00", "20:30"), size: 9, graded: 2, base: 81 },
    {
      stages: ["Connect 4"],
      slots: at([6], "08:00", "11:00"),
      size: 8,
      graded: 1,
      base: 77,
      care: ["atencao"],
    },
    { type: "VIP", stages: ["Conversation"], slots: at([5], "18:00", "19:30"), size: 2, graded: 0 },
  ],
  individual: [
    {
      type: "PERSONALIZED",
      stages: ["Connect 1", "Connect 3", "Teens 4"],
      slots: at([2, 4], "17:00", "18:30"),
      size: 4,
      graded: 1,
      base: 78,
      care: ["bem", "atencao"],
    },
    {
      type: "PERSONALIZED",
      stages: ["Connect 2"],
      slots: at([6], "09:00", "11:00"),
      size: 2,
      graded: 2,
      base: 83,
    },
    {
      type: "VIP",
      stages: ["Conversation"],
      slots: at([1, 3], "12:00", "13:00"),
      size: 1,
      graded: 1,
      base: 90,
    },
    {
      type: "VIP",
      stages: ["Connect 4"],
      slots: at([5], "07:30", "09:00"),
      size: 1,
      graded: 0,
      pending: 1,
      since: "2026-12-04",
    },
  ],
};

const PAST: PastClass[] = [
  { id: "passada-1", stage: "Connect 1", slots: at([2, 4], "19:00", "20:30"), semester: "2026.1" },
  { id: "passada-2", stage: "Teens 3", slots: at([1, 3], "14:00", "15:30"), semester: "2026.1" },
  { id: "passada-3", stage: "Kids 2", slots: at([6], "08:00", "10:00"), semester: "2025.2" },
];
const NAMES: Record<Scenario, string> = {
  novo: "Helena Siqueira Prado",
  normal: "Beatriz Nogueira Lima",
  pendencias: "Murilo Castanho Reis",
  cheio: "Beatriz Nogueira Lima",
  individual: "Otto Vilela Moraes",
  desligado: "Regina Falcão Torres",
  carregando: "Beatriz Nogueira Lima",
};

/** Planned and confirmed teaching minutes of the calendar month, the rule of `monthly-hours.ts`. */
function monthOf(classes: ClassRow[]): Teacher["month"] {
  const month = TODAY.slice(0, 7);
  const planned = classes.flatMap((row) =>
    lessonsBetween(row.id, row.slots, {
      from: row.lessons[0]?.date ?? TODAY,
      through: `${month}-31`,
    }).filter((lesson) => lesson.date.startsWith(month)),
  );
  const completed = classes.flatMap((row) =>
    row.lessons.filter((lesson) => lesson.confirmed && lesson.date.startsWith(month)),
  );
  const total = (rows: Lesson[]): number => rows.reduce((sum, row) => sum + minutesOf(row), 0);
  return { planned: total(planned), completed: total(completed) };
}

const cache = new Map<Scenario, Teacher>();
export function teacherFor(scenario: Scenario): Teacher {
  const cached = cache.get(scenario);
  if (cached) return cached;
  const gone = scenario === "desligado";
  const plans = gone ? [] : PLANS[scenario === "carregando" ? "normal" : scenario];
  const built = build(plans);
  const name = NAMES[scenario];
  const teacher: Teacher = {
    name,
    email: `${name.split(" ")[0]?.toLowerCase() ?? ""}@escola.exemplo`,
    departure: gone ? "2026-11-30" : null,
    past:
      scenario === "novo"
        ? []
        : gone
          ? [
              {
                id: "passada-0",
                stage: "Connect 2",
                slots: at([2, 4], "19:00", "20:30"),
                semester: "2026.2",
              },
              ...PAST,
            ]
          : PAST,
    month: monthOf(built.classes),
    ...built,
  };
  cache.set(scenario, teacher);
  return teacher;
}

/** Every lesson of the week, held or still to come. */
export function weekLessons(teacher: Teacher, monday: string): (Lesson & { row: ClassRow })[] {
  return teacher.classes
    .flatMap((row) =>
      lessonsBetween(row.id, row.slots, {
        from: mondayOf(monday),
        through: shift(mondayOf(monday), 6),
      })
        .filter((lesson) => lesson.date >= (row.lessons[0]?.date ?? TODAY))
        .map((lesson) => ({ ...lesson, row })),
    )
    .toSorted((left, right) =>
      `${left.date}${left.start}`.localeCompare(`${right.date}${right.start}`),
    );
}
