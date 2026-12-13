import copyPt from "../../i18n/pt";
import { STUDENT_STATUS_LABELS } from "@lazuli/validators";
import type { RouterOutputs } from "@lazuli/api";
import { AnalyticsRecords } from "./analytics-records";
import Link from "next/link";
import { trpc } from "~/lib/trpc";
import { formatAttendancePercent, formatBRLFromCents, formatDateOnlyBR } from "~/lib/format";
import { QueryNotice } from "./query-notice";
import styles from "./operations.module.css";
import type { ReactElement } from "react";

export function OverdueStudents(): ReactElement {
  const query = trpc.dashboard.overdueStudents.useQuery();
  return (
    <section className={styles.panel}>
      <header className={styles.header}>
        <div>
          <h2>{copyPt.studentsWithDelayedContract}</h2>
          <p>{copyPt.balanceOverdueTodayAttendanceLast30NoticeOpenInstallments}</p>
        </div>
        <Link
          className="text-sm text-interactive hover:underline"
          href="/recebiveis?status=vencidas"
        >
          {copyPt.openReceptibles}
        </Link>
      </header>
      {query.data ? (
        query.data.length > 0 ? (
          <OverdueTable rows={query.data} />
        ) : (
          <p>{copyPt.noStudentWithALateContract}</p>
        )
      ) : (
        <QueryNotice failed={query.isError} retry={() => void query.refetch()} />
      )}
    </section>
  );
}

function OverdueTable({
  rows,
}: {
  rows: RouterOutputs["dashboard"]["overdueStudents"];
}): ReactElement {
  return (
    <AnalyticsRecords
      rows={rows}
      label={copyPt.studentsWithDelayedContract}
      columns={[
        {
          id: "name",
          header: copyPt.student,
          width: "wide",
          cell: (row) => (
            <Link
              className="text-interactive hover:underline"
              href={`/alunos/${row.id}?secao=financeiro`}
            >
              {row.name}
            </Link>
          ),
        },
        { id: "status", header: copyPt.status, cell: (row) => STUDENT_STATUS_LABELS[row.status] },
        {
          id: "balance",
          header: copyPt.overdueBalance,
          numeric: true,
          cell: (row) => formatBRLFromCents(row.balance),
        },
        {
          id: "days",
          header: copyPt.longerDelay,
          numeric: true,
          cell: (row) => (
            <span className={styles.warning}>
              {row.days} {copyPt.days}
            </span>
          ),
        },
        {
          id: "attendance",
          header: copyPt.attendance,
          numeric: true,
          cell: (row) => formatAttendancePercent(row.attendance),
        },
        {
          id: "score",
          header: copyPt.healthScore,
          numeric: true,
          cell: (row) => row.score ?? "—",
        },
        {
          id: "notice",
          header: copyPt.lastWarning,
          cell: (row) => (row.lastNotice ? formatDateOnlyBR(row.lastNotice) : "—"),
        },
      ]}
    />
  );
}
