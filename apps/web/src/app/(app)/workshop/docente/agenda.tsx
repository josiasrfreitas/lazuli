"use client";
import { useState, type ReactElement } from "react";
import { CalendarOff, Check, ChevronLeft, ChevronRight, ClipboardX } from "lucide-react";
import { Badge, Button, InlineSkeleton, ScheduleCalendar, type CalendarView } from "@lazuli/ui";
import motion from "~/features/catalog-blocks/motion.module.css";
import { weekLessons } from "./fixtures";
import {
  capital,
  classTitle,
  cohort,
  dayName,
  hours,
  minutesOf,
  mondayOf,
  plural,
  shift,
  shortDate,
  TYPE_LABEL,
  weekdayOf,
  when,
} from "./format";
import { NOW, TODAY, type ClassRow, type Lesson, type Teacher } from "./model";
import styles from "./docente.module.css";
import week from "./week.module.css";

type Placed = Lesson & { row: ClassRow };
type State = "confirmed" | "missing" | "ahead";
const WEEKDAYS = [0, 1, 2, 3, 4, 5];

function stateOf(lesson: Placed): State {
  if (lesson.date > TODAY || (lesson.date === TODAY && lesson.end > NOW)) return "ahead";
  const held = lesson.row.lessons.find((row) => row.date === lesson.date);
  return held?.confirmed ? "confirmed" : "missing";
}

/** The next lessons, whatever the class: the agenda's answer in the overview. */
export function NextLessons({
  teacher,
  loading,
  onAgenda,
}: {
  teacher: Teacher;
  loading: boolean;
  onAgenda: () => void;
}): ReactElement {
  const monday = mondayOf(TODAY);
  const next = [...weekLessons(teacher, monday), ...weekLessons(teacher, shift(monday, 7))]
    .filter((lesson) => stateOf(lesson) === "ahead")
    .slice(0, 4);
  return (
    <section className={styles.panel} aria-labelledby="proximas-aulas" aria-busy={loading}>
      <header className={styles.panelHeader}>
        <h2 id="proximas-aulas">Próximas aulas</h2>
        <Button size="inline" variant="link" onClick={onAgenda}>
          Ver semana
        </Button>
      </header>
      <ul className={`${styles.next} ${motion.stagger}`}>
        {loading
          ? [0, 1, 2, 3].map((key) => (
              <li key={key}>
                <InlineSkeleton className="h-3.5 w-24" />
                <InlineSkeleton className="h-3.5 w-28" />
              </li>
            ))
          : next.map((lesson) => (
              <li key={`${lesson.classId}-${lesson.date}`}>
                <time dateTime={`${lesson.date}T${lesson.start}`}>{when(lesson)}</time>
                <a href={`#${lesson.classId}`}>{classTitle(lesson.row)}</a>
                <small>{cohort(lesson.row)}</small>
              </li>
            ))}
      </ul>
    </section>
  );
}

/** A week as columns of lessons. Days without a lesson shrink, so two classes do not float alone. */
export function WeekBoard({
  teacher,
  loading,
}: {
  teacher: Teacher;
  loading: boolean;
}): ReactElement {
  const [monday, setMonday] = useState(() => mondayOf(TODAY));
  const lessons = weekLessons(teacher, monday);
  const minutes = lessons.reduce((sum, lesson) => sum + minutesOf(lesson), 0);
  return (
    <section className={week.board} aria-labelledby="semana" aria-busy={loading}>
      <header className={week.header}>
        <h2 id="semana">
          {shortDate(monday)} a {shortDate(shift(monday, 5))}
        </h2>
        <span aria-live="polite">
          {loading ? "" : `${plural(lessons.length, "aula", "aulas")}, ${hours(minutes)}`}
        </span>
        <div>
          <Button
            size="sm"
            variant="ghost"
            disabled={monday === mondayOf(TODAY)}
            onClick={() => setMonday(mondayOf(TODAY))}
          >
            Esta semana
          </Button>
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label="Semana anterior"
            onClick={() => setMonday(shift(monday, -7))}
          >
            <ChevronLeft />
          </Button>
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label="Próxima semana"
            onClick={() => setMonday(shift(monday, 7))}
          >
            <ChevronRight />
          </Button>
        </div>
      </header>
      <ol className={week.days} key={monday}>
        {WEEKDAYS.map((offset) => {
          const date = shift(monday, offset);
          const own = lessons.filter((lesson) => lesson.date === date);
          return (
            <li
              key={date}
              data-today={date === TODAY || undefined}
              data-empty={(!loading && own.length === 0) || undefined}
            >
              <h3>
                {capital(dayName(weekdayOf(date)))} <span>{shortDate(date)}</span>
              </h3>
              <div className={motion.stagger}>
                {loading && <InlineSkeleton shape="block" className="h-24 w-full" />}
                {!loading &&
                  own.map((lesson) => (
                    <LessonBlock key={`${lesson.classId}-${lesson.start}`} lesson={lesson} />
                  ))}
                {!loading && own.length === 0 && <p>Sem aula</p>}
              </div>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

const STATES: Record<State, { label: string; icon: typeof Check } | null> = {
  confirmed: { label: "Chamada confirmada", icon: Check },
  missing: { label: "Sem chamada", icon: ClipboardX },
  ahead: null,
};

function LessonBlock({ lesson }: { lesson: Placed }): ReactElement {
  const state = stateOf(lesson);
  const shown = STATES[state];
  return (
    <a className={week.lesson} data-state={state} href={`#${lesson.classId}`}>
      <time dateTime={`${lesson.date}T${lesson.start}`}>
        {lesson.start} às {lesson.end}
      </time>
      <span>
        <strong>{classTitle(lesson.row)}</strong>
        {lesson.row.type !== "REGULAR" && (
          <Badge variant="neutral">{TYPE_LABEL[lesson.row.type]}</Badge>
        )}
      </span>
      <small>{cohort(lesson.row)}</small>
      {shown && (
        <small className={week.state}>
          <shown.icon aria-hidden="true" /> {shown.label}
        </small>
      )}
    </a>
  );
}

/** The shared calendar, for who needs the hours of the day. */
export function AgendaCalendar({
  teacher,
  loading,
}: {
  teacher: Teacher;
  loading: boolean;
}): ReactElement {
  const [date, setDate] = useState(TODAY);
  const [view, setView] = useState<CalendarView>("week");
  const events = weekLessons(teacher, mondayOf(date)).map((lesson) => ({
    id: `${lesson.classId}-${lesson.date}`,
    date: lesson.date,
    startTime: lesson.start,
    endTime: lesson.end,
    title: classTitle(lesson.row),
    subtitle: cohort(lesson.row),
    tone: lesson.row.type === "REGULAR" ? ("info" as const) : ("accent" as const),
  }));
  return (
    <div className={styles.calendar}>
      <ScheduleCalendar
        date={date}
        view={view}
        onDateChange={setDate}
        onViewChange={setView}
        events={events}
        density="compact"
        scrollChaining
        emptyDisplay="message"
        status={loading ? "loading" : "ready"}
        onRetry={() => setDate(TODAY)}
        onEventActivate={() => {}}
        label="Agenda do docente"
        emptyMessage="Nenhuma aula neste período"
      />
    </div>
  );
}

export function NoClasses(): ReactElement {
  return (
    <p className={styles.quiet}>
      <CalendarOff aria-hidden="true" /> Nenhuma aula na agenda.
    </p>
  );
}
