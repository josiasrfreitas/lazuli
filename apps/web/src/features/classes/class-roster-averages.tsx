"use client";
import { formatMessage } from "../../i18n/format-message";
import copyPt from "../../i18n/pt";
import type { ReactElement } from "react";
import { Activity, CalendarCheck } from "lucide-react";
import { Button, InlineSkeleton } from "@lazuli/ui";
import { gradeLabel } from "~/features/assessments/shared";
import { trpc } from "~/lib/trpc";
import styles from "./class-page.module.css";

const percent = new Intl.NumberFormat("pt-BR", { style: "percent", maximumFractionDigits: 1 });

export function ClassRosterAverages({ classId }: { classId: string }): ReactElement {
  const query = trpc.classes.rosterAverages.useQuery({ id: classId }, { staleTime: 0 });
  if (query.isError && !query.data)
    return (
      <div role="status" className="col-span-full text-caption text-muted-foreground">
        {copyPt.couldNotLoadAttendanceAndScore}{" "}
        <Button variant="link" size="inline" onClick={() => void query.refetch()}>
          {copyPt.tryAgain2}
        </Button>
      </div>
    );
  const metrics = [
    {
      label: copyPt.meanAttendance,
      icon: CalendarCheck,
      data: query.data?.attendance,
      format: (value: number): string => percent.format(value),
      unit: "",
    },
    {
      label: copyPt.averageScore,
      icon: Activity,
      data: query.data?.score,
      format: gradeLabel,
      unit: " / 100",
    },
  ];
  return (
    <>
      {metrics.map(({ label, icon: Icon, data, format, unit }) => (
        <section className={styles.occupancy} key={label} aria-label={label}>
          <h3 className="flex items-center gap-2 text-caption text-muted-foreground">
            <Icon aria-hidden="true" className="size-4 shrink-0" /> {label}
          </h3>
          {data ? (
            <>
              <p className={styles.occupancyValue}>
                {data.average === null ? "—" : format(data.average)}
                {data.average !== null && unit && <span>{unit}</span>}
              </p>
              <p className="text-caption text-muted-foreground">
                {data.count > 0
                  ? `${data.count} ${data.count === 1 ? "aluno" : "alunos"}`
                  : copyPt.noData}
              </p>
            </>
          ) : (
            <InlineSkeleton
              className="h-7 w-12"
              aria-label={formatMessage(copyPt.formatLoading, label.toLowerCase())}
            />
          )}
        </section>
      ))}
    </>
  );
}
