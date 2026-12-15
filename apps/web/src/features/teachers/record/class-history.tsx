"use client";
import { useId, useState, type ReactElement } from "react";
import Link from "next/link";
import { ChevronDown } from "lucide-react";
import type { RouterOutputs } from "@lazuli/api";
import { formatClassScheduleType } from "@lazuli/domain";
import { Badge, EmptyState, InlineSkeleton, Pagination } from "@lazuli/ui";
import { cn } from "@lazuli/ui/lib/utils";
import { formatFormat, formatTrackName } from "~/features/classes/labels";
import motion from "~/features/catalog-blocks/motion.module.css";
import { trpc } from "~/lib/trpc";
import copyPt from "../../../i18n/pt";
import { scheduleText, studentCount } from "./format";
import { PanelError } from "./panel";
import styles from "./class-history.module.css";

const PAGE_SIZE = 25;
const LOADING_ROWS = ["first", "second", "third"];
type HistoryRow = RouterOutputs["teachers"]["classes"]["rows"][number];

/** Every class link, previous and scheduled included. It is read only once it opens. */
export function ClassHistory({
  id,
  back,
  startOpen = false,
}: {
  id: string;
  back: string;
  /** When there is no current class to see first. */
  startOpen?: boolean;
}): ReactElement {
  const [toggled, setToggled] = useState(false);
  const open = startOpen !== toggled;
  const region = useId();
  return (
    <section className={styles.history}>
      <p>
        <button
          type="button"
          aria-expanded={open}
          aria-controls={region}
          onClick={() => setToggled(!toggled)}
        >
          <ChevronDown aria-hidden="true" className={motion.chevron} />
          {copyPt.allLinks}
        </button>
        <small>{copyPt.includesPreviousAndScheduledClasses}</small>
      </p>
      <div id={region} className={motion.expand} data-open={open} inert={!open}>
        <div>{open && <HistoryRows id={id} back={back} />}</div>
      </div>
    </section>
  );
}

function HistoryRows({ id, back }: { id: string; back: string }): ReactElement {
  const [page, setPage] = useState(1);
  const query = trpc.teachers.classes.useQuery({ id, page, pageSize: PAGE_SIZE });
  if (query.isError)
    return (
      <PanelError message={copyPt.couldNotLoadPreviousClasses} retry={() => void query.refetch()} />
    );
  if (!query.data) return <HistoryLoading />;
  const { rows, pageCount } = query.data;
  if (rows.length === 0)
    return (
      <EmptyState
        title={copyPt.noLinkedClass}
        description={copyPt.assignTeacherCreationOrMaintenanceClass}
      />
    );
  return (
    <>
      <ul className={cn(styles.rows, motion.stagger)}>
        {rows.map((row) => (
          <HistoryItem key={row.id} row={row} back={back} />
        ))}
      </ul>
      {pageCount > 1 && (
        <Pagination
          page={query.data.page}
          pageCount={pageCount}
          onPageChange={setPage}
          label={copyPt.classPagesLinked}
        />
      )}
    </>
  );
}

function HistoryItem({ row, back }: { row: HistoryRow; back: string }): ReactElement {
  const kind = [
    row.sharedStage && formatTrackName(row.sharedStage.track.name),
    formatFormat(row.format),
  ];
  return (
    <li>
      <span>
        <Link href={`/turmas/${row.id}?voltar=${encodeURIComponent(back)}`}>
          {row.sharedStage?.name ?? formatClassScheduleType(row.scheduleType)}
        </Link>
        <small>{kind.filter(Boolean).join(" · ")}</small>
      </span>
      <span>{scheduleText(row.scheduleSlots) || copyPt.timetableNotSet}</span>
      <span>{studentCount(row.studentCount)}</span>
      <span>{row.semester.name}</span>
      <Badge variant={row.status === "ACTIVE" ? "success" : "neutral"}>
        {row.status === "ACTIVE" ? copyPt.activeFeminine : copyPt.archivedFeminine}
      </Badge>
    </li>
  );
}

function HistoryLoading(): ReactElement {
  return (
    <ul className={styles.rows} aria-busy="true" aria-label={copyPt.loadingLinks}>
      {LOADING_ROWS.map((key) => (
        <li key={key}>
          <span>
            <InlineSkeleton className="w-24" />
            <small>
              <InlineSkeleton className="w-32" />
            </small>
          </span>
          <InlineSkeleton className="w-44 max-w-full" />
          <InlineSkeleton className="w-16" />
          <InlineSkeleton className="w-12" />
          <InlineSkeleton shape="block" className="h-5 w-12" />
        </li>
      ))}
    </ul>
  );
}
