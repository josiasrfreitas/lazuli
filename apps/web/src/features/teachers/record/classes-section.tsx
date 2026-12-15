"use client";
import type { ReactElement } from "react";
import dynamic from "next/dynamic";
import { ArrowLeft, CalendarDays, Info } from "lucide-react";
import { parseAsStringLiteral, useQueryState } from "nuqs";
import { Button, EmptyState } from "@lazuli/ui";
import { cn } from "@lazuli/ui/lib/utils";
import motion from "~/features/catalog-blocks/motion.module.css";
import copyPt from "../../../i18n/pt";
import { ClassHistory } from "./class-history";
import { classViews, firstNumbersText, hasNumbers, type ClassView } from "./class-model";
import { ClassRoom } from "./class-room";
import { ClassSelector } from "./class-selector";
import { ClassesLoading } from "./classes-loading";
import type { TeacherRecord } from "./format";
import { PanelError } from "./panel";
import { useTeacherMetrics, useTeacherNextLessons } from "./queries";
import styles from "./page.module.css";

const TeacherWeek = dynamic(() => import("./teacher-week").then((module) => module.TeacherWeek));
export const CLASS_VIEWS = ["turmas", "agenda"] as const;

/** One class at a time, or the dated week of all of them. */
export function ClassesSection({ id, back }: { id: string; back: string }): ReactElement {
  const [view, setView] = useQueryState(
    "visao-turmas",
    parseAsStringLiteral(CLASS_VIEWS).withDefault("turmas"),
  );
  const metrics = useTeacherMetrics(id);
  const lessons = useTeacherNextLessons(id);
  if (view === "agenda")
    return (
      <div className={styles.fill}>
        <div className={styles.toolbar}>
          <Button size="sm" variant="secondary" onClick={() => void setView(null)}>
            <ArrowLeft aria-hidden="true" /> {copyPt.backToTheClasses}
          </Button>
        </div>
        <TeacherWeek id={id} back={back} record={metrics.data} />
      </div>
    );
  // The dates decide the order of the calm classes, so wait for them too.
  if (metrics.isPending || (metrics.data && lessons.isPending)) return <ClassesLoading />;
  return (
    <div className={styles.section}>
      {metrics.data ? (
        <CurrentClasses
          record={metrics.data}
          views={classViews(metrics.data, lessons.data)}
          back={back}
          onWeek={() => void setView("agenda")}
        />
      ) : (
        <PanelError message={copyPt.unableToLoadTheClasses} retry={() => void metrics.refetch()} />
      )}
      <ClassHistory id={id} back={back} startOpen={!metrics.data?.classes.length} />
    </div>
  );
}

function CurrentClasses({
  record,
  views,
  back,
  onWeek,
}: {
  record: TeacherRecord;
  views: ClassView[];
  back: string;
  onWeek: () => void;
}): ReactElement {
  const [asked, setAsked] = useQueryState("turma");
  const chosen = views.find(({ row }) => row.id === asked) ?? views[0];
  if (!chosen)
    return (
      <EmptyState
        title={copyPt.noCurrentClass2}
        description={copyPt.classesAppearWhenAssigned}
        action={
          <Button size="sm" variant="secondary" onClick={onWeek}>
            <CalendarDays aria-hidden="true" /> {copyPt.viewWeek}
          </Button>
        }
      />
    );
  const alone = views.length === 1;
  return (
    <>
      {!alone && (
        <ClassSelector views={views} chosen={chosen} onChoose={(next) => void setAsked(next)} />
      )}
      <ClassRoom view={chosen} {...{ back, alone, onWeek }} />
      {!record.classes.some((row) => hasNumbers(row)) && (
        <p className={cn(styles.notice, motion.enter)}>
          <Info aria-hidden="true" /> {firstNumbersText(record)}
        </p>
      )}
    </>
  );
}
