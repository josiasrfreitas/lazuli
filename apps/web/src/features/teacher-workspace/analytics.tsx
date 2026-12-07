"use client";
import { useState, type ReactElement } from "react";
import { InlineSkeleton, SegmentedControl, SegmentedControlItem } from "@lazuli/ui";
import type { RouterOutputs } from "@lazuli/api";
import { trpc, type QueryResult } from "~/lib/trpc";
import { Metric, MetricGrid, Panel, ratioTone } from "./kit/kit";
import { TeacherPage } from "./shared";
import { Retry } from "./home-insights";
import { AttendanceChart } from "./dashboard/attendance-chart";
import { BookGrades, ClassComparison } from "./dashboard/indicator-groups";
import { IndicatorStudents, type IndicatorStudent } from "./dashboard/indicator-students";
import {
  attentionStudents,
  classNamesByStudent,
  formatGrade,
  formatRate,
  gradeTone,
  useTeacherMetrics,
  type TeacherMetrics,
} from "./dashboard/model";
import styles from "./dashboard/indicators.module.css";

const PERIODS = { "30": "30 dias", "90": "90 dias", "180": "180 dias" } as const;
type Period = keyof typeof PERIODS;
const DAYS = { "30": 30, "90": 90, "180": 180 } as const satisfies Record<Period, number>;
type PeriodRows = RouterOutputs["teacherWorkspace"]["analytics"];

/** Indicators of the teacher's own students: the period filters attendance; the rest is the semester. */
export function TeacherAnalytics(): ReactElement {
  const [period, setPeriod] = useState<Period>("30");
  const [classId, setClassId] = useState("");
  const days = DAYS[period];
  const metrics = useTeacherMetrics();
  const recent = trpc.teacherWorkspace.analytics.useQuery({ days });
  const weekly = trpc.teacherWorkspace.weeklyAttendance.useQuery({ days });
  const classes = metrics.data?.classes ?? [];
  const selected = classes.find((row) => row.id === classId);
  return (
    <TeacherPage
      title="Indicadores"
      description={
        metrics.data
          ? `Seus alunos e turmas · ${metrics.data.semesters.join(" · ") || "semestre atual"}`
          : "Seus alunos e turmas no semestre atual"
      }
    >
      <div className={styles.filters}>
        <div className={styles.filter}>
          <span className={styles.toolLabel} id="indicator-period">
            Frequência dos últimos
          </span>
          <SegmentedControl
            size="sm"
            aria-labelledby="indicator-period"
            value={period}
            onValueChange={(value) => {
              if (value && Object.hasOwn(PERIODS, value)) setPeriod(value as Period);
            }}
          >
            {Object.entries(PERIODS).map(([key, label]) => (
              <SegmentedControlItem key={key} value={key}>
                {label}
              </SegmentedControlItem>
            ))}
          </SegmentedControl>
        </div>
        {classes.length > 1 && (
          <div className={styles.chips} role="group" aria-label="Turma">
            {[{ id: "", name: "Todas as turmas" }, ...classes].map((row) => (
              <button
                key={row.id || "all"}
                type="button"
                className={styles.chip}
                aria-pressed={classId === row.id}
                onClick={() => setClassId(row.id)}
              >
                {row.name}
              </button>
            ))}
          </div>
        )}
      </div>
      {metrics.isError ? (
        <Panel>
          <Retry message="Não foi possível carregar os indicadores." retry={metrics.refetch} />
        </Panel>
      ) : !metrics.data ? (
        <IndicatorsSkeleton />
      ) : (
        <Indicators
          metrics={metrics.data}
          classId={classId}
          className={selected?.name}
          days={days}
          recent={recent.data}
          weekly={weekly}
        />
      )}
    </TeacherPage>
  );
}

function Indicators({
  metrics,
  classId,
  className,
  days,
  recent,
  weekly,
}: {
  metrics: TeacherMetrics;
  classId: string;
  className: string | undefined;
  days: number;
  recent: PeriodRows | undefined;
  weekly: QueryResult<RouterOutputs["teacherWorkspace"]["weeklyAttendance"]>;
}): ReactElement {
  const group = metrics.classes.find((row) => row.id === classId);
  const ids = group ? new Set(group.studentIds) : undefined;
  const students = metrics.students.filter((row) => !ids || ids.has(row.id));
  const names = classNamesByStudent(metrics.classes);
  const periodRows = (recent ?? []).filter((row) => !classId || row.classId === classId);
  const present = periodRows.reduce((sum, row) => sum + row.present, 0);
  const absent = periodRows.reduce((sum, row) => sum + row.absent, 0);
  const rate = present + absent ? present / (present + absent) : null;
  const calls = group?.calls ?? metrics.calls;
  const grades = group ? group.grades : metrics.grades;
  const attention = attentionStudents(students).length;
  const occurrences = metrics.occurrences.filter((row) => !ids || ids.has(row.studentId));
  const open = occurrences.filter((row) => row.status !== "CLOSED").length;
  const rows: IndicatorStudent[] = students.map((student) => ({
    ...student,
    classes: names.get(student.id) ?? [],
    period: periodRows
      .filter((row) => row.studentId === student.id)
      .reduce(
        (total, row) => ({
          present: total.present + row.present,
          absent: total.absent + row.absent,
        }),
        { present: 0, absent: 0 },
      ),
  }));
  return (
    <>
      <MetricGrid label={className ? `Indicadores de ${className}` : "Indicadores das suas turmas"}>
        <Metric
          label={`Frequência · ${days} dias`}
          value={recent ? formatRate(rate) : <InlineSkeleton className="h-8 w-16 rounded-sm" />}
          tone={ratioTone(rate)}
          detail={
            recent &&
            (present + absent
              ? `${present} presenças · ${absent} faltas`
              : "Sem chamadas confirmadas")
          }
        />
        <Metric
          label="Média das notas"
          value={formatGrade(grades)}
          tone={gradeTone(grades)}
          detail={`Escala 0–100 · corte 60`}
        />
        <Metric
          label="Chamadas confirmadas"
          value={calls.due ? formatRate(calls.confirmed / calls.due) : "—"}
          tone={
            calls.due ? ratioTone(calls.confirmed / calls.due, { good: 0.95, low: 0.8 }) : "neutral"
          }
          detail={`${calls.confirmed} de ${calls.due} aulas`}
        />
        <Metric
          label="Alunos em atenção"
          value={attention}
          tone={attention ? "warning" : "default"}
          detail={`de ${students.length} alunos`}
        />
        <Metric
          label="Ocorrências"
          value={occurrences.length}
          detail={open ? `${open} em aberto` : "Nenhuma em aberto"}
        />
      </MetricGrid>
      <div className={styles.split}>
        <Panel
          title="Frequência semanal"
          description={`Chamadas confirmadas nos últimos ${days} dias`}
        >
          {weekly.isError ? (
            <Retry message="Não foi possível carregar a frequência." retry={weekly.refetch} />
          ) : weekly.data ? (
            <AttendanceChart rows={weekly.data} classId={classId} />
          ) : (
            <InlineSkeleton className="h-48 w-full rounded-lg" />
          )}
        </Panel>
        <Panel title="Notas por livro" description="Médias do semestre por bloco de avaliação">
          <BookGrades books={metrics.books} />
        </Panel>
      </div>
      {!classId && (
        <Panel
          title="Minhas turmas"
          description="Semestre atual, com as chamadas que você confirmou"
        >
          <ClassComparison classes={metrics.classes} students={metrics.students} />
        </Panel>
      )}
      <Panel
        title="Alunos"
        description="Situação de saúde, frequência, notas e ocorrências que você acompanha"
      >
        <IndicatorStudents rows={rows} days={days} />
      </Panel>
    </>
  );
}

function IndicatorsSkeleton(): ReactElement {
  return (
    <div className="grid gap-4" role="status" aria-busy="true" aria-label="Carregando indicadores">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[0, 1, 2, 3].map((row) => (
          <InlineSkeleton key={row} className="h-24 rounded-xl" />
        ))}
      </div>
      <InlineSkeleton className="h-64 rounded-xl" />
      <InlineSkeleton className="h-80 rounded-xl" />
    </div>
  );
}
