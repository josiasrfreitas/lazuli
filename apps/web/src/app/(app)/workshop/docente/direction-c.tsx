"use client";
import type { ReactElement } from "react";
import { Button } from "@lazuli/ui";
import { useQueryState } from "nuqs";
import motion from "~/features/catalog-blocks/motion.module.css";
import { WeekBoard } from "./agenda";
import { AnalyticsBoard } from "./analytics-board";
import { attentionOf, type Target } from "./attention";
import { AttentionList } from "./attention-list";
import { classTitle, firstAndLast } from "./format";
import { needsCare, studentsOf } from "./model";
import { Departed, PastClasses, type ViewProps } from "./shared";
import { StudentsSection } from "./students-section";
import { reasons } from "./students-model";
import styles from "./docente.module.css";

/** C: the week opens the record; classes and students share one table, numbers have their own tab. */
export function DirectionC(props: ViewProps): ReactElement {
  const { teacher, loading, section, navigate } = props;
  const [, setCare] = useQueryState("acompanhar");
  if (teacher.departure) return <Departed teacher={teacher} />;
  const go = (target: Target): void => {
    if (target.kind === "care") void setCare("true");
    navigate(target.kind === "occurrences" ? "indicadores" : "turmas");
  };
  if (section === "turmas")
    return (
      <div className={styles.section}>
        <StudentsSection teacher={teacher} loading={loading} collapsed />
        {!loading && <PastClasses teacher={teacher} />}
      </div>
    );
  if (section === "indicadores")
    return <AnalyticsBoard teacher={teacher} loading={loading} onGo={go} />;
  return <Week {...props} go={go} />;
}

function Week({
  teacher,
  loading,
  go,
}: ViewProps & { go: (target: Target) => void }): ReactElement {
  const care = studentsOf(teacher)
    .filter((student) => needsCare(student))
    .toSorted((left, right) => (left.score ?? 0) - (right.score ?? 0));
  return (
    <div className={styles.section}>
      <WeekBoard teacher={teacher} loading={loading} />
      <div className={care.length > 0 || loading ? styles.halves : undefined}>
        <AttentionList
          items={attentionOf(teacher).filter((item) => item.id !== "priority")}
          loading={loading}
          quiet="Chamadas em dia e nenhuma ocorrência esperando."
          onGo={go}
        />
        {!loading && care.length > 0 && (
          <section className={styles.panel} aria-labelledby="para-acompanhar">
            <header className={styles.panelHeader}>
              <h2 id="para-acompanhar">Alunos para acompanhar</h2>
              <Button size="inline" variant="link" onClick={() => go({ kind: "care" })}>
                Ver os {care.length}
              </Button>
            </header>
            <ul className={`${styles.people} ${motion.stagger}`}>
              {care.slice(0, 5).map((student) => (
                <li key={student.id}>
                  <a href={`#${student.id}`}>{firstAndLast(student.name)}</a>
                  <span>{reasons(student)[0]}</span>
                  <small>
                    {classTitle(
                      teacher.classes.find((row) => row.id === student.classId) ?? { stages: [] },
                    )}
                  </small>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </div>
  );
}
