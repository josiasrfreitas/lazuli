"use client";
import { formatMessage } from "../../i18n/format-message";
import copyPt from "../../i18n/pt";
import { saoPauloDateOnly } from "@lazuli/domain";
import { StudentAvatar } from "~/components/student-avatar";
import type { CSSProperties, ReactElement } from "react";
import { BookOpen, FileText, RotateCw } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import type { RouterOutputs } from "@lazuli/api";
import {
  Badge,
  buttonVariants,
  cn,
  tableHeadClassName,
  TableContainer,
  TablePagination,
  DataTable,
  type BadgeVariant,
  type DataTableColumn,
  type DataTableState,
} from "@lazuli/ui";
import { formatBRLFromCents } from "~/lib/format";
import { trpc } from "~/lib/trpc";
import { financeLink } from "~/features/students/finance-link";
import { paymentPlanLabel } from "./contract-form-model";
import { contractListInput, type ContractFilters } from "./contract-filters";
import { ContractMaterial } from "./contract-material-status";
import styles from "./contracts-table.module.css";

const PAGE_SIZE = 25;
const MILLISECONDS_PER_DAY = 86_400_000;
const FULL_SCHOLARSHIP_PERCENT = 100;
export type ContractRow = RouterOutputs["finance"]["listContracts"]["rows"][number];

const STATUS_LABELS: Record<ContractRow["status"], string> = {
  INADIMPLENTE: copyPt.pastDue,
  EM_DIA: copyPt.upToDate,
  QUITADO: copyPt.paidInFull,
  SEM_SALDO: copyPt.noBalanceToBeCharged,
  CANCELADO: copyPt.cancelledFeminine,
};
const STATUS_VARIANTS: Record<ContractRow["status"], BadgeVariant> = {
  INADIMPLENTE: "destructive",
  EM_DIA: "success",
  QUITADO: "neutral",
  SEM_SALDO: "neutral",
  CANCELADO: "neutral",
};

/** What is overdue says its amount in the badge; a cancelled contract keeps its word beside it. */
function ContractFinancialStatus({ row }: { row: ContractRow }): ReactElement {
  const { overdueTodayCents = 0, status } = row;
  const overdue = formatMessage(copyPt.formatOverdueToday, formatBRLFromCents(overdueTodayCents));
  const owes = overdueTodayCents > 0;
  return (
    <>
      {(!owes || status !== "INADIMPLENTE") && (
        <Badge variant={STATUS_VARIANTS[status]}>{STATUS_LABELS[status]}</Badge>
      )}
      {owes && <Badge variant="destructive">{overdue}</Badge>}
    </>
  );
}

const PERCENT = 100;

export function ContractPaymentProgress({
  progress,
}: {
  progress: ContractRow["paymentProgress"];
}): ReactElement {
  const { paid, total, waived, cancelled } = progress;
  if (total === 0)
    return (
      <span className="text-caption text-muted-foreground">{copyPt.noMonthlyInstalments}</span>
    );
  const label = formatMessage(copyPt.formatOfPaid, paid, total);
  const exceptions = [
    waived > 0 ? `${waived} ${waived === 1 ? "dispensada" : "dispensadas"}` : null,
    cancelled > 0 ? `${cancelled} ${cancelled === 1 ? "cancelada" : "canceladas"}` : null,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <div className="flex flex-col gap-1.5">
      <span aria-hidden="true" className="font-numeric whitespace-nowrap">
        {label}
      </span>
      <div
        role="progressbar"
        aria-label={copyPt.paidInstallments}
        aria-valuemin={0}
        aria-valuemax={total}
        aria-valuenow={paid}
        aria-valuetext={exceptions ? `${label}; ${exceptions}` : label}
        className="h-1.5 w-full overflow-hidden rounded-full bg-secondary"
      >
        <div
          className="h-full w-(--payment-progress) rounded-full bg-interactive"
          style={{ "--payment-progress": `${(paid / total) * PERCENT}%` } as CSSProperties}
        />
      </div>
    </div>
  );
}

const MONTH_INDEX_OFFSET = 1;
const SHORT_YEAR_DIGITS = 2;
const MONTH_ABBREVIATIONS = [
  "Jan",
  copyPt.feb,
  copyPt.mar,
  copyPt.apr,
  copyPt.mayLabel,
  "Jun",
  "Jul",
  copyPt.aug,
  copyPt.sep,
  copyPt.oct,
  "Nov",
  copyPt.dec,
] as const;

function shortCivilDate(value: string): string {
  const [year, month, day] = value.split("-");
  return `${day} ${MONTH_ABBREVIATIONS[Number(month) - MONTH_INDEX_OFFSET]} ${year?.slice(-SHORT_YEAR_DIGITS)}`;
}

const COLUMN_WIDTHS = {
  student: "medium",
  status: "narrow",
  term: "medium",
  placement: "standard",
  amount: "standard",
  paymentProgress: "standard",
  payer: "narrow",
} as const satisfies Record<string, NonNullable<DataTableColumn<ContractRow>["width"]>>;

function termHint(end: string): string {
  const days = (Date.parse(end) - Date.parse(saoPauloDateOnly(new Date()))) / MILLISECONDS_PER_DAY;
  if (days === 0) return copyPt.theTermEndsToday;
  const duration =
    Math.abs(days) === 1 ? copyPt.value1Day : formatMessage(copyPt.formatDays, Math.abs(days));
  return days > 0
    ? formatMessage(copyPt.formatEndsIn, duration)
    : formatMessage(copyPt.formatEndedAgo, duration);
}

export const contractColumns: readonly DataTableColumn<ContractRow>[] = [
  {
    id: "student",
    header: copyPt.student,
    width: COLUMN_WIDTHS.student,
    cell: (row) => (
      <div className="flex items-center gap-3">
        <StudentAvatar colorKey={row.student.id} name={row.student.fullName} size="sm" />
        <span className="min-w-0 font-medium break-words whitespace-normal">
          {row.student.fullName}
        </span>
      </div>
    ),
  },
  {
    id: "status",
    header: "Status",
    width: COLUMN_WIDTHS.status,
    cell: (row) => <ContractFinancialStatus row={row} />,
  },
  {
    id: "term",
    header: copyPt.effectivePeriod,
    width: COLUMN_WIDTHS.term,
    cell: (row) => (
      <span
        title={termHint(row.endsOn)}
        tabIndex={0}
        aria-label={`${shortCivilDate(row.startsOn)} a ${shortCivilDate(row.endsOn)}. ${termHint(row.endsOn)}`}
        className="font-numeric whitespace-nowrap text-muted-foreground"
      >
        <time dateTime={row.startsOn}>{shortCivilDate(row.startsOn)}</time>
        {" → "}
        <time dateTime={row.endsOn}>{shortCivilDate(row.endsOn)}</time>
      </span>
    ),
  },
  {
    id: "placement",
    header: copyPt.stageClass,
    width: COLUMN_WIDTHS.placement,
    cell: (row) =>
      row.student.placements.length > 0
        ? row.student.placements.map((placement) => (
            <span
              key={`${placement.classCode}-${placement.stageCode}`}
              className="block break-words"
            >
              {placement.description ?? placement.stageCode}
            </span>
          ))
        : "—",
  },
  {
    id: "amount",
    header: copyPt.plan,
    width: COLUMN_WIDTHS.amount,
    numeric: true,
    cell: (row) => (
      <div className="grid gap-1 font-numeric">
        <span>{paymentPlanLabel(row.installmentCount, row.uniformInstallmentAmountCents)}</span>
        {row.scholarshipPct > 0 && (
          <span className="text-caption text-muted-foreground">
            {copyPt.scholarship}{" "}
            {row.scholarshipPct === FULL_SCHOLARSHIP_PERCENT
              ? "integral"
              : formatMessage(copyPt.formatOf2, row.scholarshipPct.toLocaleString("pt-BR"))}
          </span>
        )}
      </div>
    ),
  },
  {
    id: "paymentProgress",
    header: copyPt.payment,
    width: COLUMN_WIDTHS.paymentProgress,
    cell: (row) => <ContractPaymentProgress progress={row.paymentProgress} />,
  },
  {
    id: "payer",
    header: copyPt.payer,
    width: COLUMN_WIDTHS.payer,
    cell: (row) => <span className="break-words">{row.payer.name}</span>,
  },
];

function ContractGroup({
  rows,
  followUp,
}: {
  rows: ContractRow[];
  followUp: boolean;
}): ReactElement {
  const search = useSearchParams().toString();
  const back = search ? `/contratos?${search}` : "/contratos";
  const first = rows[0]!;
  const materialOwner = followUp ? (rows.find((row) => row.renewalPending) ?? first) : first;
  const { student } = first;
  const history = followUp ? rows.flatMap((row) => row.materials) : [];
  return (
    <section aria-labelledby={`contract-group-${student.id}`} className={styles.group}>
      <header className={styles.student}>
        <StudentAvatar colorKey={student.id} name={student.fullName} size="sm" />
        <div className="min-w-0">
          <h2 id={`contract-group-${student.id}`} className="font-semibold">
            {student.fullName}
          </h2>
          {student.placements.map((placement) => (
            <p
              key={`${placement.classCode}-${placement.stageCode}`}
              className="text-xs text-muted-foreground"
            >
              {[placement.modality, placement.description ?? placement.stageCode]
                .filter(Boolean)
                .join(" · ")}
            </p>
          ))}
        </div>
      </header>
      <div className={styles.records}>
        {rows.map((row) => (
          <ContractRecord
            key={row.id}
            row={row}
            followUp={followUp}
            owner={row === materialOwner}
            purchases={followUp && row === materialOwner ? history : row.materials}
            back={back}
          />
        ))}
      </div>
    </section>
  );
}

function RecordActions({
  row,
  back,
  terms,
}: {
  row: ContractRow;
  back: string;
  terms: boolean;
}): ReactElement {
  return (
    <div className={styles.actions}>
      {terms && (
        <Link
          className={buttonVariants({
            variant: row.renewalPending ? "link" : "text",
            size: "inline",
          })}
          href={financeLink(row.student.id, {
            [row.renewalPending ? "renovarContrato" : "matricula"]: row.id,
            voltar: back,
          })}
        >
          {row.renewalPending ? <RotateCw aria-hidden /> : <FileText aria-hidden />}
          {row.renewalPending ? copyPt.renewTheContract : copyPt.finance}
        </Link>
      )}
      <Link
        className={buttonVariants({ variant: "text", size: "inline" })}
        href={financeLink(row.student.id, { material: "1", voltar: back })}
      >
        <BookOpen aria-hidden />
        {copyPt.materials}
      </Link>
    </div>
  );
}
function ContractRecord({
  row,
  followUp,
  owner,
  purchases,
  back,
}: {
  row: ContractRow;
  followUp: boolean;
  owner: boolean;
  purchases: ContractRow["materials"];
  back: string;
}): ReactElement | null {
  const terms = !followUp || row.renewalPending;
  const outlook = owner ? (row.materialOutlook ?? []) : [];
  const actionable = outlook.filter((item) => item.status === "ACQUIRE");

  if (!terms && actionable.length === 0) return null;
  return (
    <div key={row.id} className={styles.record}>
      {terms && <ContractTerms row={row} />}
      <ContractMaterial
        row={row}
        purchases={purchases}
        outlook={followUp && !terms ? actionable : outlook}
      />
      <RecordActions row={row} back={back} terms={Boolean(terms)} />
    </div>
  );
}
/** A contract without tuition installments only shows a cancellation or a late fee or book. */
function ContractPlan({ row }: { row: ContractRow }): ReactElement {
  if (row.installmentCount === 0)
    return row.status === "CANCELADO" || row.status === "INADIMPLENTE" ? (
      <ContractFinancialStatus row={row} />
    ) : (
      <span className="text-muted-foreground">
        <span aria-hidden="true">—</span>
        <span className="sr-only">{copyPt.noMonthlyPayments}</span>
      </span>
    );
  return (
    <>
      <div>{paymentPlanLabel(row.installmentCount, row.uniformInstallmentAmountCents)}</div>
      <ContractFinancialStatus row={row} />
    </>
  );
}

function ContractTerms({ row }: { row: ContractRow }): ReactElement {
  return (
    <>
      <div className={styles.term}>
        <span className={styles.caption}>{copyPt.effectivePeriod}</span>
        <div title={termHint(row.endsOn)}>
          <time dateTime={row.startsOn}>{shortCivilDate(row.startsOn)}</time>
          {" → "}
          <time dateTime={row.endsOn}>{shortCivilDate(row.endsOn)}</time>
        </div>
        {row.renewalPending && <Badge variant="warning">{termHint(row.endsOn)}</Badge>}
      </div>
      <div className={styles.plan}>
        <span className={styles.caption}>{copyPt.tuitionPayments}</span>
        <ContractPlan row={row} />
      </div>
    </>
  );
}

export function ContractsTable({ filters }: { filters: ContractFilters }): ReactElement {
  const { search, payerId, studentId, startsFrom, endsTo, status } = filters;
  const list = trpc.finance.listContracts.useQuery(contractListInput(filters));
  const filtered = [
    filters.followUp,
    filters.materialState,
    filters.scheduleType,
    search.trim(),
    payerId,
    studentId,
    startsFrom,
    endsTo,
    status,
  ].some(Boolean);
  const groups = list.data ? groupContracts(list.data.rows) : undefined;
  if (list.data && groups && groups.length > 0 && !list.isError) {
    return (
      <ContractGroups
        groups={groups}
        total={list.data.total}
        fetching={list.isFetching}
        filters={filters}
      />
    );
  }
  return (
    <DataTable<{ id: string; rows: ContractRow[] }>
      label={copyPt.monthlyContracts}
      columns={[
        {
          id: "student",
          header: copyPt.studentAndContracts,
          cell: (group) => <ContractGroup rows={group.rows} followUp={filters.followUp} />,
        },
      ]}
      state={contractListState({ groups, filtered, failed: list.isError })}
      errorTitle="Não foi possível carregar os contratos"
      empty={{
        title: copyPt.noContractRegistered,
        description: copyPt.createTheFirstContractToStart,
      }}
      onRetry={() => void list.refetch()}
      pagination={{
        page: filters.page,
        pageSize: PAGE_SIZE,
        onPageChange: filters.setPage,
        itemLabel: { singular: "aluno", plural: "alunos" },
        ...(list.data
          ? {
              pageCount: Math.max(1, Math.ceil(list.data.total / PAGE_SIZE)),
              totalItems: list.data.total,
            }
          : { loading: true }),
      }}
    />
  );
}

type StudentContractGroup = { id: string; rows: ContractRow[] };

function groupContracts(rows: ContractRow[]): StudentContractGroup[] {
  const byStudent = new Map<string, ContractRow[]>();
  for (const row of rows) {
    const contracts = byStudent.get(row.student.id);
    if (contracts) contracts.push(row);
    else byStudent.set(row.student.id, [row]);
  }
  return Array.from(byStudent, ([id, contracts]) => ({ id, rows: contracts }));
}

function contractListState({
  groups,
  filtered,
  failed,
}: {
  groups: StudentContractGroup[] | undefined;
  filtered: boolean;
  failed: boolean;
}): DataTableState<StudentContractGroup> {
  if (failed) return { kind: "error" };
  if (groups === undefined) return { kind: "loading" };
  if (groups.length > 0) return { kind: "data", rows: groups };
  return { kind: filtered ? "noResults" : "empty" };
}

function ContractGroups({
  groups,
  total,
  fetching,
  filters,
}: {
  groups: StudentContractGroup[];
  total: number;
  fetching: boolean;
  filters: ContractFilters;
}): ReactElement {
  return (
    <TableContainer
      viewportBound
      aria-busy={fetching}
      footer={
        <TablePagination
          page={filters.page}
          pageSize={PAGE_SIZE}
          pageCount={Math.max(1, Math.ceil(total / PAGE_SIZE))}
          totalItems={total}
          onPageChange={filters.setPage}
          itemLabel={{ singular: "aluno", plural: "alunos" }}
        />
      }
    >
      <div className={styles.list}>
        <div
          className={cn(
            styles.headings,
            tableHeadClassName(),
            "sticky top-0 z-10 border-b border-table-heading-border bg-table-heading",
          )}
        >
          <span>{copyPt.studentAndClass}</span>
          <span>{copyPt.effectivePeriod}</span>
          <span>{copyPt.tuitionPayments}</span>
          <span>{copyPt.nextMaterial}</span>
          <span>{copyPt.actions}</span>
        </div>
        {groups.map((group) => (
          <ContractGroup key={group.id} rows={group.rows} followUp={filters.followUp} />
        ))}
      </div>
    </TableContainer>
  );
}
