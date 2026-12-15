"use client";
import type { ReactElement } from "react";
import { ArrowUpRight, CalendarDays, Info, LayoutList } from "lucide-react";
import { useQueryState } from "nuqs";
import { Button, InlineSkeleton } from "@lazuli/ui";
import motion from "~/features/catalog-blocks/motion.module.css";
import { AgendaCalendar } from "./agenda";
import { summaryOf } from "./analytics";
import { AnalyticsBoard } from "./analytics-board";
import { attentionInClass, attentionOf, type Target } from "./attention";
import { AttentionList } from "./attention-list";
import { ClassChoice, classAlerts, Reading } from "./class-item";
import { classTitle, decimal, percent, plural, schedule, when, whole } from "./format";
import { hasNumbers, pendingLessons, type ClassRow, type Teacher } from "./model";
import { Departed, orderClasses, PastClasses, type ViewProps } from "./shared";
import { StudentNames, StudentsTable } from "./students-table";
import styles from "./docente.module.css";
import split from "./split.module.css";

/** B: classes stay on the left; the right side is the teacher or the chosen class, students included. */
export function DirectionB(props: ViewProps): ReactElement {
  const { teacher, loading, section } = props;
  const [chosen, setChosen] = useQueryState("turma");
  if (teacher.departure) return <Departed teacher={teacher} />;
  if (section === "agenda")
    return (
      <div className={styles.fill}>
        <AgendaCalendar teacher={teacher} loading={loading} />
      </div>
    );
  const rows = orderClasses(teacher.classes, "proxima");
  const row = loading ? undefined : teacher.classes.find((item) => item.id === chosen);
  return (
    <div className={split.split}>
      <nav className={split.side} aria-label="Turmas do docente">
        <button
          type="button"
          className={split.all}
          aria-current={row ? undefined : "true"}
          onClick={() => void setChosen(null)}
        >
          <LayoutList aria-hidden="true" /> Todas as turmas
        </button>
        <ul id="turmas-do-docente">
          {loading
            ? [0, 1, 2, 3].map((key) => (
                <li key={key} className={split.choiceLoading}>
                  <InlineSkeleton className="h-4 w-28" />
                  <InlineSkeleton className="h-3 w-44" />
                </li>
              ))
            : rows.map((item) => (
                <li key={item.id}>
                  <ClassChoice
                    row={item}
                    selected={item.id === row?.id}
                    onSelect={() => void setChosen(item.id)}
                  />
                </li>
              ))}
        </ul>
        {!loading && <PastClasses teacher={teacher} />}
      </nav>
      <div className={`${split.main} ${motion.enter}`} key={row?.id ?? "todas"}>
        {row ? (
          <ClassView row={row} teacher={teacher} />
        ) : (
          <AllClasses teacher={teacher} loading={loading} onClass={(id) => void setChosen(id)} />
        )}
      </div>
    </div>
  );
}

function AllClasses({
  teacher,
  loading,
  onClass,
}: {
  teacher: Teacher;
  loading: boolean;
  onClass: (id: string) => void;
}): ReactElement {
  const go = (target: Target): void => {
    if (target.kind === "lessons" || target.kind === "class") onClass(target.classId);
    else if (target.kind === "classes")
      document.querySelector<HTMLElement>("#turmas-do-docente button")?.focus();
    else
      document
        .querySelector(
          target.kind === "care" ? "#cartao-teacher-health" : "#cartao-teacher-occurrences",
        )
        ?.scrollIntoView({ block: "center", behavior: "smooth" });
  };
  return (
    <>
      <AttentionList
        items={attentionOf(teacher)}
        loading={loading}
        quiet="Chamadas em dia, sem aluno prioritário e sem ocorrência esperando."
        onGo={go}
      />
      <AnalyticsBoard teacher={teacher} loading={loading} onGo={go} />
    </>
  );
}

function ClassView({ row, teacher }: { row: ClassRow; teacher: Teacher }): ReactElement {
  const items = attentionInClass(row, teacher);
  const pending = pendingLessons(row).length;
  return (
    <>
      <header className={split.classHeader}>
        <div>
          <h2>{classTitle(row)}</h2>
          <p>
            {schedule(row.slots)}
            {row.next && (
              <span>
                <CalendarDays aria-hidden="true" /> Próxima: {when(row.next)}
              </span>
            )}
          </p>
        </div>
        <Button
          size="sm"
          variant="secondary"
          render={<a href={`#${row.id}`} />}
          nativeButton={false}
        >
          Abrir turma <ArrowUpRight aria-hidden="true" />
        </Button>
      </header>
      {hasNumbers(row) ? (
        <ClassNumbers row={row} />
      ) : (
        <p className={styles.notice}>
          <Info aria-hidden="true" /> Score, média e faltas aparecem com a primeira chamada
          confirmada. {pending > 0 && `${plural(pending, "aula já passou", "aulas já passaram")}.`}
        </p>
      )}
      {items.length > 0 && <AttentionList items={items} loading={false} quiet="" onGo={() => {}} />}
      {hasNumbers(row) ? (
        <StudentsTable groups={[{ row, students: row.students }]} layout="flat" />
      ) : (
        <StudentNames groups={[{ row, students: row.students }]} />
      )}
    </>
  );
}

function ClassNumbers({ row }: { row: ClassRow }): ReactElement {
  const alerts = classAlerts(row);
  const one = summaryOf({ classes: [row] } as Teacher);
  return (
    <dl className={split.numbers}>
      <div>
        <dt>Score médio</dt>
        <dd>
          <Reading label="Score" value={row.score} format={whole} alert={alerts.score} />
        </dd>
        <dd>
          {one.scored} de {plural(one.students, "aluno", "alunos")} com dado
        </dd>
      </div>
      <div>
        <dt>Média das notas</dt>
        <dd>
          <Reading label="Média" value={row.grade} format={decimal} alert={alerts.grade} />
        </dd>
        <dd>
          {one.graded} de {one.students} com nota
        </dd>
      </div>
      <div>
        <dt>Faltas</dt>
        <dd>
          <Reading label="Faltas" value={row.absence} format={percent} alert={alerts.absence} />
        </dd>
        <dd>Sem abater reposições</dd>
      </div>
      <div>
        <dt>Chamadas confirmadas</dt>
        <dd>
          <Reading
            label="Chamadas"
            value={one.confirmed}
            format={(value) => `${whole(value)} de ${one.due}`}
            alert={one.confirmed < one.due ? "há chamada sem confirmar" : undefined}
          />
        </dd>
        <dd>Aulas que já passaram</dd>
      </div>
    </dl>
  );
}
