import type { Scenario } from "./model";

/*
 * Every number below has an existing read behind it: `students.attendanceHistory`,
 * `assessments.student`, `assessments.class`, `classRecords.progress`, the planning calendar and
 * the follow-up lists. Nothing here needs a new metric.
 */
export type LessonState = "present" | "absent" | "compensated";
export type Lesson = { date: string; state: LessonState };
export type Grade = {
  id: string;
  label: string;
  unitOne: number | null;
  unitTwo: number | null;
  classAverage: number | null;
};
export type FollowUpEntry = {
  id: string;
  kind: "occurrence" | "intervention";
  title: string;
  detail: string;
  category?: string;
  status?: "Aberta" | "Em acompanhamento" | "Encerrada";
  date: string;
  daysAgo: number;
  author: string;
  /** Title of the occurrence this intervention answers. */
  answers?: string;
};
export type Pedagogy = {
  enrollment: { individual: boolean; teacher: string; schedule: string; since: string };
  lessons: Lesson[];
  grades: Grade[];
  stage: {
    track: string;
    name: string;
    previous: { name: string; period: string }[];
    given: number;
    remaining: number;
    endsOn: string;
    latest: { date: string; text: string } | null;
  };
  followUp: FollowUpEntry[];
};

export const CUT = 60;
export const MIN_ATTENDANCE = 0.75;
const LESSONS_PER_WEEK = 2;
const DAYS_BETWEEN = [5, 2];
const LAST_LESSON = Date.UTC(2026, 11, 10);
const DAY_MS = 86_400_000;

/** One letter per lesson, oldest first: p present, a absent, c absent and made up later. */
function lessons(pattern: string): Lesson[] {
  const states = { p: "present", a: "absent", c: "compensated" } as const;
  let day = LAST_LESSON;
  return [...pattern]
    .toReversed()
    .map((letter, index) => {
      if (index > 0) day -= (DAYS_BETWEEN[index % LESSONS_PER_WEEK] ?? 1) * DAY_MS;
      return {
        date: new Date(day).toISOString().slice(0, 10),
        state: states[letter as keyof typeof states],
      };
    })
    .toReversed();
}

function grades(rows: [number | null, number | null, number | null][]): Grade[] {
  return (["Written", "Listening", "Oral", "Participação"] as const).map((label, index) => {
    const [unitOne = null, unitTwo = null, classAverage = null] = rows[index] ?? [];
    return { id: label, label, unitOne, unitTwo, classAverage };
  });
}

const OCCURRENCES: FollowUpEntry[] = [
  {
    id: "o1",
    kind: "occurrence",
    title: "Não entregou a tarefa da Unit 6",
    detail: "Disse que não conseguiu abrir o áudio em casa. Combinamos nova entrega na terça.",
    category: "Tarefa de casa",
    status: "Aberta",
    date: "10/12/2026",
    daysAgo: 5,
    author: "Rafael Mendes",
  },
  {
    id: "o2",
    kind: "occurrence",
    title: "Dificuldade com passado simples na fala",
    detail: "Escreve bem, mas troca os tempos quando fala sem preparo.",
    category: "Aprendizagem",
    status: "Em acompanhamento",
    date: "24/11/2026",
    daysAgo: 21,
    author: "Rafael Mendes",
  },
  {
    id: "i1",
    kind: "intervention",
    title: "Roteiro de fala antes de cada aula",
    detail: "Dez minutos de conversa guiada no início das aulas até o fim da Unit 8.",
    date: "26/11/2026",
    daysAgo: 19,
    author: "Coordenação",
    answers: "Dificuldade com passado simples na fala",
  },
];
const MANY: FollowUpEntry[] = [
  ...OCCURRENCES,
  ...[
    ["Chegou 30 minutos atrasada", "Participação", "Aberta", "08/12/2026", 7],
    ["Sem o livro pela terceira vez", "Material", "Aberta", "03/12/2026", 12],
    ["Conversa paralela durante a prova", "Comportamento", "Encerrada", "19/11/2026", 26],
    ["Tarefa copiada de colega", "Tarefa de casa", "Encerrada", "12/11/2026", 33],
    ["Não quis participar da dinâmica", "Participação", "Encerrada", "29/10/2026", 47],
    ["Saiu antes do fim da aula", "Comportamento", "Encerrada", "15/10/2026", 61],
  ].map(([title, category, status, date, daysAgo], index): FollowUpEntry => ({
    id: `m${index}`,
    kind: "occurrence",
    title: String(title),
    detail: "Registro feito pelo docente ao fim da aula.",
    category: String(category),
    status: status as "Aberta",
    date: String(date),
    daysAgo: Number(daysAgo),
    author: "Rafael Mendes",
  })),
].toSorted((left, right) => left.daysAgo - right.daysAgo);

const STAGE: Pedagogy["stage"] = {
  track: "Connect",
  name: "Connect 2",
  previous: [{ name: "Connect 1", period: "fev a set/2026" }],
  given: 20,
  remaining: 12,
  endsOn: "04/02/2027",
  latest: { date: "10/12/2026", text: "Unit 7, até a página 84" },
};

export function pedagogyFor(scenario: Scenario, ppt: boolean): Pedagogy {
  const solo = (rows: [number | null, number | null, number | null][]): Grade[] =>
    grades(rows.map(([one, two, average]) => [one, two, ppt ? null : average]));
  const base: Pedagogy = {
    enrollment: {
      individual: ppt,
      teacher: "Rafael Mendes",
      schedule: "Terça e quinta, 19:00 às 20:30",
      since: "01/10/2026",
    },
    lessons: lessons("pppppapppppcppppappp"),
    grades: solo([
      [72, 80, 74],
      [70, 66, 71],
      [64, 72, 78],
      [90, 92, 85],
    ]),
    stage: STAGE,
    followUp: OCCURRENCES,
  };
  if (scenario === "inadimplente")
    return {
      ...base,
      lessons: lessons("ppapppaappcpapppaapp"),
      grades: solo([
        [66, 58, 74],
        [61, 55, 71],
        [58, null, 78],
        [70, 62, 85],
      ]),
      followUp: MANY,
    };
  if (scenario === "saudavel")
    return {
      ...base,
      lessons: lessons("pppppppapppppppppppp"),
      grades: solo([
        [82, 88, 74],
        [78, 84, 71],
        [80, 86, 78],
        [94, 96, 85],
      ]),
      followUp: OCCURRENCES.slice(1),
    };
  if (scenario === "recente" || scenario === "sem-dados")
    return {
      ...base,
      enrollment: { ...base.enrollment, since: "08/12/2026" },
      lessons: lessons(scenario === "recente" ? "p" : ""),
      grades: solo([
        [null, null, null],
        [null, null, null],
        [null, null, null],
        [null, null, null],
      ]),
      stage: {
        ...STAGE,
        previous: [],
        given: scenario === "recente" ? 1 : 0,
        remaining: scenario === "recente" ? 31 : 32,
        latest: null,
        endsOn: "08/04/2027",
      },
      followUp: [],
    };
  return scenario === "sem-contrato" ? { ...base, followUp: [] } : base;
}

export function attendance(rows: Lesson[]): {
  attended: number;
  absent: number;
  compensated: number;
  rate: number;
} {
  const absent = rows.filter((row) => row.state === "absent").length;
  const compensated = rows.filter((row) => row.state === "compensated").length;
  const attended = rows.length - absent;
  return { attended, absent, compensated, rate: rows.length > 0 ? attended / rows.length : 0 };
}

/** Attendance per month, oldest first. */
export function monthly(rows: Lesson[]): { month: string; rate: number; held: number }[] {
  const months = new Map<string, Lesson[]>();
  for (const row of rows) {
    const key = row.date.slice(0, 7);
    months.set(key, [...(months.get(key) ?? []), row]);
  }
  return [...months].map(([key, held]) => ({
    month: new Intl.DateTimeFormat("pt-BR", { month: "long", timeZone: "UTC" }).format(
      new Date(`${key}-01T00:00:00Z`),
    ),
    rate: attendance(held).rate,
    held: held.length,
  }));
}

export function effective(grade: Grade): number | null {
  const known = [grade.unitOne, grade.unitTwo].filter((value) => value !== null);
  return known.length > 0 ? known.reduce((total, value) => total + value, 0) / known.length : null;
}
export function average(values: (number | null)[]): number | null {
  const known = values.filter((value) => value !== null);
  return known.length > 0 ? known.reduce((total, value) => total + value, 0) / known.length : null;
}
export function shortDate(iso: string): string {
  const [, month, day] = iso.split("-");
  return `${day}/${month}`;
}
export function followUpSummary(entries: FollowUpEntry[]): {
  open: number;
  occurrences: number;
  interventions: number;
  latest: FollowUpEntry | undefined;
} {
  const occurrences = entries.filter((entry) => entry.kind === "occurrence");
  return {
    open: occurrences.filter((entry) => entry.status !== "Encerrada").length,
    occurrences: occurrences.length,
    interventions: entries.length - occurrences.length,
    latest: occurrences[0],
  };
}
