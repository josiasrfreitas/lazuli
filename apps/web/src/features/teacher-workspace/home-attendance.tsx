import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { Button } from "@lazuli/ui";
import { trpc } from "~/lib/trpc";
import { formatAttendancePercent } from "~/lib/format";
import { AttendanceTrend } from "../finance-analytics/attendance-trend";
import { QueryNotice } from "../finance-analytics/query-notice";
import styles from "../finance-analytics/operations.module.css";
import layout from "./home.module.css";
import type { RouterOutputs } from "@lazuli/api";
import type { ReactElement } from "react";

export function HomeAttendance(): ReactElement {
  const query = trpc.teacherWorkspace.weeklyAttendance.useQuery({ days: 30 });
  const present = query.data?.reduce((count, row) => count + row.present, 0) ?? 0;
  const marked = query.data?.reduce((count, row) => count + row.marked, 0) ?? 0;
  return (
    <section className={styles.panel}>
      <header className={styles.header}>
        <div>
          <h2>Frequência dos meus alunos</h2>
          <p>Chamadas confirmadas nos últimos 30 dias</p>
        </div>
        <Button
          size="sm"
          variant="ghost"
          nativeButton={false}
          render={<Link href="/professor/analytics" />}
        >
          Ver Analytics <ArrowUpRight aria-hidden="true" />
        </Button>
      </header>
      {query.data ? (
        <>
          {marked > 0 && (
            <div className="text-sm">
              <strong className="text-xl text-info">
                {formatAttendancePercent(present / marked)}
              </strong>{" "}
              · {present} de {marked} presenças possíveis
            </div>
          )}
          <AttendanceTrend rows={query.data} group="" />
          <ClassAttendance rows={query.data} />
        </>
      ) : (
        <QueryNotice failed={query.isError} retry={() => void query.refetch()} />
      )}
    </section>
  );
}

function ClassAttendance({
  rows,
}: {
  rows: RouterOutputs["teacherWorkspace"]["weeklyAttendance"];
}): ReactElement | null {
  const classes = trpc.teacherWorkspace.classes.useQuery();
  const totals = new Map<string, { name: string; present: number; marked: number }>();
  for (const row of classes.data ?? []) {
    if (row.current) totals.set(row.id, { name: row.name, present: 0, marked: 0 });
  }
  for (const row of rows) {
    const total = totals.get(row.classId) ?? { name: row.className, present: 0, marked: 0 };
    total.present += row.present;
    total.marked += row.marked;
    totals.set(row.classId, total);
  }
  const measured = [...totals.values()].filter((row) => row.marked > 0).length;
  if (measured < 2) return null;
  const ranked = [...totals].toSorted(
    ([, left], [, right]) =>
      Number(right.marked > 0) - Number(left.marked > 0) ||
      left.name.localeCompare(right.name, "pt-BR"),
  );
  return (
    <section className="grid gap-2">
      <h3>Frequência por turma</h3>
      {ranked.map(([id, row]) => (
        <div key={id} className="flex flex-wrap items-center justify-between gap-x-2 text-sm">
          <span>
            {row.name} ·{" "}
            {row.marked
              ? `${formatAttendancePercent(row.present / row.marked)} (${row.present} de ${row.marked})`
              : "Sem chamadas confirmadas"}
          </span>
          {row.marked > 0 && (
            <span className={`${styles.rate} ${layout.classRate}`}>
              <meter
                aria-label={`Frequência de ${row.name}`}
                min={0}
                max={row.marked}
                value={row.present}
              />
            </span>
          )}
        </div>
      ))}
    </section>
  );
}
