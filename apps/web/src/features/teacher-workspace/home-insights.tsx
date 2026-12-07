"use client";
import type { ReactElement } from "react";
import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { Badge, InlineSkeleton } from "@lazuli/ui";
import type { RouterOutputs } from "@lazuli/api";
import { StudentAvatar } from "~/components/student-avatar";
import { trpc } from "~/lib/trpc";
import { Metric, MetricGrid, Panel, RatioBar, ratioTone, type KitTone } from "./kit/kit";
import { AttendanceChart } from "./dashboard/attendance-chart";
import {
  attentionStudents,
  classNamesByStudent,
  formatRate,
  type TeacherMetrics,
} from "./dashboard/model";
import type { HomeState } from "./home-state";
import styles from "./home.module.css";

type WeeklyRows = RouterOutputs["teacherWorkspace"]["weeklyAttendance"];
type MetricsQuery = { data: TeacherMetrics | undefined; isError: boolean; refetch: () => unknown };
type WeeklyQuery = { data: WeeklyRows | undefined; isError: boolean; refetch: () => unknown };
const ATTENTION_PREVIEW = 6;

export const BADGE_FOR_TONE: Record<
  KitTone,
  "success" | "destructive" | "warning" | "neutral" | "info"
> = {
  present: "success",
  absent: "destructive",
  warning: "warning",
  neutral: "neutral",
  default: "info",
};

function weeklyTotals(rows: WeeklyRows | undefined): { present: number; marked: number } {
  return (rows ?? []).reduce(
    (total, row) => ({ present: total.present + row.present, marked: total.marked + row.marked }),
    { present: 0, marked: 0 },
  );
}

/** Four figures that answer "how are my students doing and what is waiting for me". */
export function HomeKpis({
  home,
  pending,
  metrics,
  weekly,
}: Pick<HomeState, "home" | "pending"> & {
  metrics: MetricsQuery;
  weekly: WeeklyQuery;
}): ReactElement {
  const totals = weeklyTotals(weekly.data);
  const rate = totals.marked ? totals.present / totals.marked : null;
  const attention = metrics.data ? attentionStudents(metrics.data.students).length : undefined;
  const missingGrades = home.data?.assessments.reduce((sum, row) => sum + row.missingGrades, 0);
  const gradedStudents = home.data?.assessments.length ?? 0;
  const loading = <InlineSkeleton className="h-8 w-16 rounded-sm" />;
  return (
    <MetricGrid label="Resumo dos seus alunos">
      <Metric
        label="Frequência · 30 dias"
        value={weekly.data ? formatRate(rate) : loading}
        tone={ratioTone(rate)}
        detail={
          weekly.data &&
          (totals.marked
            ? `${totals.present} de ${totals.marked} presenças`
            : "Sem chamadas confirmadas")
        }
      />
      <Metric
        label="Alunos em atenção"
        value={attention ?? loading}
        tone={attention ? "warning" : "default"}
        detail={metrics.data && `de ${metrics.data.studentCount} alunos atuais`}
      />
      <Metric
        label="Aulas sem registro"
        value={pending.data ? pending.data.length : loading}
        tone={pending.data?.length ? "absent" : "default"}
        detail={
          pending.data && (pending.data.length ? "Chamada ou registro pendente" : "Tudo em dia")
        }
      />
      <Metric
        label="Notas pendentes"
        value={missingGrades ?? loading}
        tone={missingGrades ? "warning" : "default"}
        detail={
          home.data &&
          (gradedStudents
            ? `${gradedStudents} ${gradedStudents === 1 ? "aluno" : "alunos"} a avaliar`
            : "Nenhuma avaliação aberta")
        }
      />
    </MetricGrid>
  );
}

export function HomeAttention({ metrics }: { metrics: MetricsQuery }): ReactElement {
  const rows = metrics.data ? attentionStudents(metrics.data.students) : [];
  const classes = metrics.data ? classNamesByStudent(metrics.data.classes) : new Map();
  return (
    <Panel
      title="Alunos em atenção"
      labelledBy="teacher-attention-title"
      description="Saúde, frequência, notas e ocorrências do semestre"
      action={
        rows.length > ATTENTION_PREVIEW && (
          <Link href="/professor/alunos?atencao=1" className={styles.panelLink}>
            Ver todos
            <ArrowUpRight aria-hidden="true" className="size-4" />
          </Link>
        )
      }
    >
      {metrics.isError ? (
        <Retry message="Não foi possível carregar os indicadores." retry={metrics.refetch} />
      ) : !metrics.data ? (
        <ListSkeleton />
      ) : rows.length === 0 ? (
        <p className={styles.quiet}>Nenhum aluno com sinal de atenção agora.</p>
      ) : (
        <ul className={styles.attention}>
          {rows.slice(0, ATTENTION_PREVIEW).map(({ student, reasons }) => (
            <li key={student.id}>
              <Link href={`/professor/alunos/${student.id}`} className={styles.attentionRow}>
                <StudentAvatar name={student.name} colorKey={student.id} />
                <span className="min-w-0 flex-1">
                  <strong>{student.name}</strong>
                  <span className={styles.attentionClass}>
                    {(classes.get(student.id) ?? []).join(" · ")}
                  </span>
                  <span className={styles.reasons}>
                    {reasons.map((reason) => (
                      <Badge key={reason.key} variant={BADGE_FOR_TONE[reason.tone]}>
                        {reason.label}
                      </Badge>
                    ))}
                  </span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

export function HomeAttendance({
  weekly,
  metrics,
}: {
  weekly: WeeklyQuery;
  metrics: MetricsQuery;
}): ReactElement {
  const classes = trpc.teacherWorkspace.classes.useQuery();
  const totals = new Map<string, { name: string; present: number; marked: number }>();
  for (const row of classes.data ?? [])
    if (row.current) totals.set(row.id, { name: row.name, present: 0, marked: 0 });
  for (const row of weekly.data ?? []) {
    const total = totals.get(row.classId) ?? { name: row.className, present: 0, marked: 0 };
    total.present += row.present;
    total.marked += row.marked;
    totals.set(row.classId, total);
  }
  const grades = new Map(metrics.data?.classes.map((row) => [row.id, row.grades]));
  const ranked = [...totals].toSorted(
    ([, left], [, right]) =>
      Number(right.marked > 0) - Number(left.marked > 0) ||
      left.name.localeCompare(right.name, "pt-BR"),
  );
  return (
    <Panel
      title="Frequência das turmas"
      labelledBy="teacher-attendance-title"
      description="Chamadas confirmadas nos últimos 30 dias"
      action={
        <Link href="/professor/analytics" className={styles.panelLink}>
          Indicadores
          <ArrowUpRight aria-hidden="true" className="size-4" />
        </Link>
      }
    >
      {weekly.isError ? (
        <Retry message="Não foi possível carregar a frequência." retry={weekly.refetch} />
      ) : !weekly.data ? (
        <ListSkeleton />
      ) : (
        <>
          <AttendanceChart rows={weekly.data} label="Frequência semanal dos seus alunos" />
          {ranked.length > 0 && (
            <ul className={styles.classRates} aria-label="Frequência por turma">
              {ranked.map(([id, row]) => {
                const rate = row.marked ? row.present / row.marked : null;
                const grade = grades.get(id);
                return (
                  <li key={id}>
                    <Link href={`/professor/turmas/${id}`} className={styles.classRate}>
                      <span className={styles.classRateHead}>
                        <strong>{row.name}</strong>
                        <span data-tone={ratioTone(rate)}>{formatRate(rate)}</span>
                      </span>
                      <RatioBar
                        ratio={rate ?? 0}
                        tone={ratioTone(rate)}
                        label={`Frequência de ${row.name}: ${formatRate(rate)}`}
                      />
                      <span className={styles.classRateDetail}>
                        {row.marked
                          ? `${row.present} de ${row.marked} presenças`
                          : "Sem chamadas confirmadas"}
                        {grade !== undefined && grade !== null && ` · média ${Math.round(grade)}`}
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </>
      )}
    </Panel>
  );
}

export function Retry({ message, retry }: { message: string; retry: () => unknown }): ReactElement {
  return (
    <p className={styles.quiet} role="alert">
      {message}{" "}
      <button type="button" className={styles.inlineAction} onClick={() => void retry()}>
        Tentar novamente
      </button>
    </p>
  );
}

function ListSkeleton(): ReactElement {
  return (
    <div className="grid gap-3" role="status" aria-busy="true" aria-label="Carregando">
      {[0, 1, 2].map((row) => (
        <div key={row} className="flex items-center gap-3">
          <InlineSkeleton className="size-8 rounded-full" />
          <div className="grid flex-1 gap-2">
            <InlineSkeleton className="h-3.5 w-40 max-w-full rounded-sm" />
            <InlineSkeleton className="h-3 w-24 rounded-sm" />
          </div>
        </div>
      ))}
    </div>
  );
}
