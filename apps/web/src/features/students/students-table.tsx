import { formatMessage } from "../../i18n/format-message";
import copyPt from "../../i18n/pt";
import { StudentAvatar } from "~/components/student-avatar";
import type { CSSProperties, ReactElement, ReactNode } from "react";

import { ClipboardList, MessageCircle, SearchX, UserRoundPlus } from "lucide-react";

import type { StudentListRow } from "@lazuli/validators";
import {
  Badge,
  Button,
  cn,
  EmptyState,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableActionRow,
  TableEmpty,
  TableHead,
  TableHeader,
  TablePagination,
  TableRow,
  TableSkeleton,
} from "@lazuli/ui";

import type { StudentPendingKind } from "@lazuli/validators";

import { PendingCell } from "./pending-cells";
import {
  DEFAULT_LAYOUT,
  type ColumnSpec,
  type ColumnWidth,
  type ExtraColumnId,
  type PendingLayout,
} from "./pending-columns";
import { StudentScore, StudentScores } from "./student-score";
import { namesakeHint } from "~/features/shared/namesake";
import { EM_DASH } from "~/lib/format";
import type { TablePaginationAdapterProps } from "~/lib/pagination";
import {
  attendanceCellVm,
  financeCellVm,
  whatsAppVm,
  type FactCellVm,
  type StudentsTableState,
} from "./view-model";

// Explicit widths + `table-fixed` keep the columns in place across the data,
// loading and empty states — with auto layout the empty row's colspan lets
// the headers slide between states. The pending layouts reuse the same widths.
const WIDTH_CLASS: Record<ColumnWidth, string> = {
  student: "w-[25%]",
  class: "w-1/5",
  teacher: "w-[17%]",
  score: "w-16",
  wide: "w-[22%]",
  standard: "w-[15%]",
  narrow: "w-[10%]",
};
// Pending layouts give every fact column a content-sized width in rem (codes, dates,
// "há 19 dias", amounts) and leave the student column without one, so it takes whatever
// room is left. The table's minimum width is the sum of those widths plus room for a name:
// below it the table scrolls sideways instead of squeezing the facts or the names.
const PENDING_COLUMN_REM: Record<ColumnWidth, number> = {
  student: 0,
  class: 10,
  teacher: 10,
  score: 6,
  wide: 14,
  standard: 9,
  narrow: 7,
};
const PENDING_WIDTH_CLASS: Record<ColumnWidth, string> = {
  student: "",
  class: "w-40",
  teacher: "w-40",
  score: "w-24",
  wide: "w-56",
  standard: "w-36",
  narrow: "w-28",
};
const STUDENT_MIN_REM = 16;
const ACTIONS_REM = 6;
/** Pending layouts grow in 8rem steps, from 48rem up to 96rem. */
const MIN_WIDTH = { step: 8, floor: 48, ceiling: 96, defaultRem: 42 } as const;

function widthClass(layout: PendingLayout, column: ColumnSpec): string {
  return (layout.name === "default" ? WIDTH_CLASS : PENDING_WIDTH_CLASS)[column.width];
}

function minWidthRem(layout: PendingLayout): number {
  if (layout.name === "default") return MIN_WIDTH.defaultRem;
  const needed = layout.columns.reduce(
    (sum, column) => sum + PENDING_COLUMN_REM[column.width],
    STUDENT_MIN_REM + ACTIONS_REM,
  );
  const stepped = Math.ceil(needed / MIN_WIDTH.step) * MIN_WIDTH.step;
  return Math.min(MIN_WIDTH.ceiling, Math.max(MIN_WIDTH.floor, stepped));
}

/** Widths live on `col` elements so header, skeleton and empty rows share them. */
function ColumnWidths({ layout }: { layout: PendingLayout }): ReactElement {
  return (
    <colgroup>
      {layout.columns.map((column) => (
        <col className={widthClass(layout, column)} key={column.id} />
      ))}
      {/* Continue-registration and WhatsApp buttons side by side. */}
      <col className="w-24" />
    </colgroup>
  );
}

/** Data columns plus the trailing actions column. */
function columnCount(layout: PendingLayout): number {
  return layout.columns.length + 1;
}

function numericColumns(layout: PendingLayout): number[] {
  return layout.columns.flatMap((column, index) => (column.numeric ? [index] : []));
}

function FactCell({ vm, centered }: { vm: FactCellVm; centered?: boolean }): ReactElement {
  return (
    <TableCell
      numeric
      className={cn(
        centered && "text-center",
        vm.tone === "muted" && "text-muted-foreground",
        vm.tone === "success" && "text-success",
        vm.tone === "destructive" && "text-destructive",
      )}
    >
      <span className={cn(vm.numeric && "font-numeric")}>{vm.label}</span>
    </TableCell>
  );
}

function EnrollmentCell({ enrollment }: { enrollment: StudentListRow["enrollment"] }): ReactNode {
  if (enrollment === null) {
    return <TableCell className="text-muted-foreground">{EM_DASH}</TableCell>;
  }

  return (
    <TableCell>
      <span className="block truncate font-numeric tabular-nums" title={enrollment.classCode}>
        {enrollment.classCode}
      </span>
    </TableCell>
  );
}

function StudentActions({
  row,
  onContinue,
}: {
  row: StudentListRow;
  onContinue?: ((id: string) => void) | undefined;
}): ReactElement {
  const whatsapp = whatsAppVm(row);
  return (
    <TableCell onClick={(event) => event.stopPropagation()}>
      <div className="flex items-center justify-end gap-1">
        {row.registrationPending && onContinue && (
          <Button
            size="icon-sm"
            variant="ghost"
            className="cursor-pointer"
            title={copyPt.continueRegister}
            aria-label={formatMessage(copyPt.formatContinueRegistrationFor, row.fullName)}
            onClick={() => onContinue(row.id)}
          >
            <ClipboardList aria-hidden="true" />
          </Button>
        )}
        {whatsapp && (
          <Button
            nativeButton={false}
            render={
              <a aria-label={whatsapp.label} href={whatsapp.url} rel="noreferrer" target="_blank" />
            }
            size="icon-sm"
            variant="ghost"
          >
            <MessageCircle aria-hidden="true" />
          </Button>
        )}
      </div>
    </TableCell>
  );
}

function StudentNameCell({ row }: { row: StudentListRow }): ReactElement {
  const hint = namesakeHint(row.namesake);
  return (
    <TableCell>
      <div className="flex min-w-0 items-center gap-3">
        <StudentAvatar colorKey={row.id} name={row.fullName} size="sm" />
        <span className="min-w-0 break-words font-medium text-foreground">
          {row.fullName}
          {hint && (
            <span className="block text-caption font-normal text-muted-foreground">{hint}</span>
          )}
        </span>
        {row.isScholarshipStudent && <Badge variant="info">{copyPt.scholarshipRecipient}</Badge>}
        {row.isMinor ? <Badge variant="neutral">{copyPt.minor2}</Badge> : null}
      </div>
    </TableCell>
  );
}

function isExtra(column: ColumnSpec): column is ColumnSpec & { id: ExtraColumnId } {
  return !["student", "class", "teacher", "score", "attendance", "finance"].includes(column.id);
}

function StudentCell({
  column,
  row,
  kinds,
}: {
  column: ColumnSpec;
  row: StudentListRow;
  kinds: readonly StudentPendingKind[];
}): ReactNode {
  if (isExtra(column)) {
    return <PendingCell column={column} facts={row.pendingFacts} kinds={kinds} />;
  }
  switch (column.id) {
    case "student": {
      return <StudentNameCell row={row} />;
    }
    case "class": {
      return <EnrollmentCell enrollment={row.enrollment} />;
    }
    case "teacher": {
      return <TableCell>{row.enrollment?.teacherName ?? EM_DASH}</TableCell>;
    }
    case "score": {
      return (
        <TableCell numeric>
          <StudentScore studentId={row.id} />
        </TableCell>
      );
    }
    case "attendance": {
      return <FactCell centered vm={attendanceCellVm(row.attendance)} />;
    }
    default: {
      return <FactCell vm={financeCellVm(row.finance)} />;
    }
  }
}

export function StudentsTableRow({
  row,
  onOpen,
  onContinue,
  layout = DEFAULT_LAYOUT,
  kinds = [],
}: {
  row: StudentListRow;
  onOpen: (id: string) => void;
  onContinue?: ((id: string) => void) | undefined;
  layout?: PendingLayout;
  kinds?: readonly StudentPendingKind[];
}): ReactElement {
  return (
    <TableActionRow onActivate={() => onOpen(row.id)}>
      {layout.columns.map((column) => (
        <StudentCell column={column} key={column.id} kinds={kinds} row={row} />
      ))}
      <StudentActions row={row} onContinue={onContinue} />
    </TableActionRow>
  );
}

function StatesRow({
  state,
  onRetry,
  layout,
  skeletonRows,
}: {
  state: StudentsTableState;
  onRetry: () => void;
  layout: PendingLayout;
  skeletonRows: number;
}): ReactNode {
  const span = columnCount(layout);
  if (state.kind === "loading") {
    return <LoadingRow layout={layout} rows={skeletonRows} />;
  }

  if (state.kind === "error") {
    return (
      <TableEmpty colSpan={span}>
        <EmptyState
          action={
            <Button onClick={onRetry} size="sm" variant="secondary">
              {copyPt.tryAgain}
            </Button>
          }
          title={copyPt.unableToLoadStudents}
          description={copyPt.checkTheConnectionAndTryAgain}
        />
      </TableEmpty>
    );
  }

  if (state.kind === "noResults") {
    return (
      <TableEmpty colSpan={span}>
        <EmptyState
          description={copyPt.adjustTheSearchOrStatusFilter}
          icon={<SearchX />}
          title={copyPt.noStudentFound}
        />
      </TableEmpty>
    );
  }

  return (
    <TableEmpty colSpan={span}>
      <EmptyState
        description={copyPt.registerTheFirstStudentToBegin}
        icon={<UserRoundPlus />}
        title={copyPt.noStudentsRegistered}
      />
    </TableEmpty>
  );
}

function LoadingRow({ layout, rows }: { layout: PendingLayout; rows: number }): ReactElement {
  return (
    <TableSkeleton
      columns={columnCount(layout)}
      rows={rows}
      numericColumns={numericColumns(layout)}
      label={copyPt.loadingStudentsProgress}
    />
  );
}

const DEFAULT_SKELETON_ROWS = 10;

export type StudentsTablePagination = TablePaginationAdapterProps;

function StudentsPagination({ pagination }: { pagination: StudentsTablePagination }): ReactNode {
  return <TablePagination itemLabel={{ singular: "aluno", plural: "alunos" }} {...pagination} />;
}

function StudentsTableHead({ column }: { column: ColumnSpec }): ReactElement {
  return (
    <TableHead className={cn(column.centered && "text-center")} numeric={column.numeric}>
      <span className="block truncate" title={column.label}>
        {column.label}
      </span>
    </TableHead>
  );
}

export function StudentsTable({
  state,
  onRetry,
  onOpenRow,
  onContinue,
  pagination,
  layout = DEFAULT_LAYOUT,
  kinds = [],
  skeletonRows = DEFAULT_SKELETON_ROWS,
}: {
  state: StudentsTableState;
  onRetry: () => void;
  onOpenRow: (id: string) => void;
  onContinue?: ((id: string) => void) | undefined;
  pagination: StudentsTablePagination;
  /** Columns for the active pending filter; the regular listing by default. */
  layout?: PendingLayout;
  kinds?: readonly StudentPendingKind[];
  /** Placeholder rows; callers pass the previous row count to avoid a height jump. */
  skeletonRows?: number;
}): ReactElement {
  return (
    <StudentScores ids={state.kind === "data" ? state.rows.map((row) => row.id) : []}>
      <TableContainer footer={<StudentsPagination pagination={pagination} />} viewportBound>
        <Table
          aria-busy={state.kind === "loading"}
          aria-label={copyPt.studentList}
          className="table-fixed min-w-(--students-table-min)"
          style={{ "--students-table-min": `${minWidthRem(layout)}rem` } as CSSProperties}
        >
          <ColumnWidths layout={layout} />
          <TableHeader sticky>
            <TableRow className="hover:bg-transparent">
              {layout.columns.map((column) => (
                <StudentsTableHead column={column} key={column.id} />
              ))}
              <TableHead className="text-center">
                <span className="sr-only">{copyPt.actions}</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {state.kind === "data" ? (
              state.rows.map((row) => (
                <StudentsTableRow
                  key={row.id}
                  kinds={kinds}
                  layout={layout}
                  onOpen={onOpenRow}
                  onContinue={onContinue}
                  row={row}
                />
              ))
            ) : (
              <StatesRow
                layout={layout}
                onRetry={onRetry}
                skeletonRows={skeletonRows}
                state={state}
              />
            )}
          </TableBody>
        </Table>
      </TableContainer>
    </StudentScores>
  );
}
