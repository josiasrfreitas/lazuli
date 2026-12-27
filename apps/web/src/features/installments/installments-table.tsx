import copyPt from "../../i18n/pt";
import type { ReactNode, ReactElement } from "react";
import { BadgePercent } from "lucide-react";
import {
  Avatar,
  Badge,
  DataTable,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableContainer,
  TableActionRow,
  TableRow,
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
  type DataTableColumn,
  type DataTableState,
} from "@lazuli/ui";
import type {
  FinanceInstallmentRow,
  FinanceOverduePayerGroup,
  FinancePayerGroup,
} from "@lazuli/validators";
import { namesakeHint } from "~/features/shared/namesake";
import { InstallmentRowActions } from "./installment-actions";
import { formatBRLFromCents, formatDateOnlyBR } from "~/lib/format";
import { useAtMost, useCompactColumns } from "~/lib/use-compact-columns";
import {
  businessDate,
  installmentAmountVm,
  installmentVm,
  overduePayerSummaryVm,
} from "./view-model";
import { installmentColumnMode, type InstallmentSituation } from "./column-policy";
import { PaymentSelectionCheckbox, PaymentSelectionHeaderCheckbox } from "./payment/selection";

type PayerGroup = FinanceOverduePayerGroup | FinancePayerGroup;

function InstallmentAmount({
  row,
  column,
}: {
  row: FinanceInstallmentRow;
  column: "nominal" | "paid";
}): ReactElement {
  const amount = installmentAmountVm(row);
  const description = column === "paid" ? amount.discount : null;
  const formattedValue = column === "nominal" ? amount.nominal : amount.paid;
  const value = (
    <span className="font-numeric inline-flex items-center gap-1.5 whitespace-nowrap tabular-nums">
      {formattedValue}
      {description === null ? null : (
        <BadgePercent aria-hidden="true" className="size-3.5 text-muted-foreground" />
      )}
    </span>
  );
  if (description === null) return value;
  return (
    <TooltipProvider>
      <Tooltip>
        <TooltipTrigger
          render={
            <span
              tabIndex={0}
              aria-label={`${formattedValue}. ${description}`}
              className="inline-flex"
            >
              {value}
            </span>
          }
        />
        <TooltipContent side="top">{description}</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}

function NamedPerson({
  person,
  payerName,
}: {
  person: FinanceInstallmentRow["beneficiaries"][number];
  payerName: string;
}): ReactElement {
  const { namesake } = person;
  // The payer's column, right beside it, usually says the responsible already.
  const hint =
    namesake?.className && namesake.responsible === payerName
      ? namesake.className
      : namesakeHint(namesake);
  return (
    <span className="block">
      {person.fullName}
      {hint && <span className="block text-caption text-muted-foreground">{hint}</span>}
    </span>
  );
}

/** How many columns fit; the full table takes more than a 1280 px screen has. */
export type InstallmentLayout = "phone" | "tablet" | "laptop" | "full";
const TABLET = 1179;
const LAPTOP = 1359;
function useInstallmentLayout(): InstallmentLayout {
  const [phone, tablet, laptop] = [useCompactColumns(), useAtMost(TABLET), useAtMost(LAPTOP)];
  if (phone) return "phone";
  if (tablet) return "tablet";
  return laptop ? "laptop" : "full";
}

function payerColumn(): DataTableColumn<FinanceInstallmentRow> {
  return {
    id: "payer",
    header: copyPt.payer,
    width: "standard",
    cell: (row) => <span className="break-words">{row.payer.name}</span>,
  };
}

function installmentIdentityColumns(
  grouped: boolean,
  tight: boolean,
): DataTableColumn<FinanceInstallmentRow>[] {
  const payer = grouped ? [] : [payerColumn()];
  if (tight) return [studentColumn({ dated: false }), ...payer, dueColumn()];
  return [
    {
      id: "sequence",
      header: copyPt.sequence,
      width: "narrow",
      cell: (row) => (
        <span className="font-numeric whitespace-nowrap tabular-nums">
          {installmentVm(row, "").sequence}
        </span>
      ),
    },
    {
      id: "origin",
      header: copyPt.source2,
      width: "compact",
      cell: (row) => <span className="break-words">{installmentVm(row, "").origin}</span>,
    },
    ...payer,
    {
      id: "beneficiaries",
      header: copyPt.student,
      width: "standard",
      cell: (row) => (
        <span className="break-words">
          {row.beneficiaries.length === 0 && "—"}
          {row.beneficiaries.map((person) => (
            <NamedPerson key={person.studentId} person={person} payerName={row.payer.name} />
          ))}
        </span>
      ),
    },
    dueColumn(),
  ];
}

export function installmentColumns(input: {
  today: string;
  situations: readonly InstallmentSituation[];
  grouped: boolean;
  layout?: InstallmentLayout;
}): readonly DataTableColumn<FinanceInstallmentRow>[] {
  const { today, situations, grouped } = input;
  const mode = installmentColumnMode(situations);
  const selectable = mode !== "paid" && mode !== "waived";
  if (input.layout === "phone") return phoneColumns({ today, selectable });
  if (input.layout === "tablet") return tabletColumns({ today, selectable });
  return [
    ...(selectable ? [selectionColumn()] : []),
    ...installmentIdentityColumns(grouped, input.layout === "laptop"),
    {
      id: "nominal",
      header: copyPt.nominalValue,
      width: "narrow",
      numeric: true,
      cell: (row) => <InstallmentAmount row={row} column="nominal" />,
    },
    ...(situations.length === 0 || situations.includes("OVERDUE") ? [todayColumn()] : []),
    ...conditionalColumns(mode, today),
    actionsColumn(),
  ];
}

/** The one amount a phone shows: what came in, what is asked for today, or the charge itself. */
function compactAmount(row: FinanceInstallmentRow): string {
  if (row.status === "PAID") return formatBRLFromCents(row.paidAmountCents);
  return formatBRLFromCents(row.owedTodayCents ?? row.originalAmountCents);
}

/** The student, with what the charge is below: one column where three do not fit. */
function studentColumn({ dated }: { dated: boolean }): DataTableColumn<FinanceInstallmentRow> {
  return {
    id: "beneficiaries",
    header: copyPt.student,
    width: dated ? "standard" : "medium",
    cell: (row) => {
      const { sequence, origin, dueDate } = installmentVm(row, "");
      return (
        <span className="block break-words">
          {row.beneficiaries.length === 0 && row.payer.name}
          {row.beneficiaries.map((person) => (
            <NamedPerson key={person.studentId} person={person} payerName={row.payer.name} />
          ))}
          {dated && <span className="font-numeric block tabular-nums">{dueDate}</span>}
          <span className="block text-caption whitespace-nowrap text-muted-foreground">
            {origin} · {sequence}
          </span>
        </span>
      );
    },
  };
}

/** On a phone: who, when, how much and how it stands. The line itself opens everything else. */
function phoneColumns(input: {
  today: string;
  selectable: boolean;
}): readonly DataTableColumn<FinanceInstallmentRow>[] {
  return [
    ...(input.selectable ? [selectionColumn()] : []),
    studentColumn({ dated: true }),
    {
      id: "amount",
      header: copyPt.amount,
      width: "compact",
      numeric: true,
      cell: (row) => (
        <span className="grid justify-items-end gap-1">
          <span className="font-numeric whitespace-nowrap tabular-nums">{compactAmount(row)}</span>
          <InstallmentStatus row={row} today={input.today} />
        </span>
      ),
    },
  ];
}

/** On a tablet the one amount and the status stay in sight, each in its column. */
function tabletColumns(input: {
  today: string;
  selectable: boolean;
}): readonly DataTableColumn<FinanceInstallmentRow>[] {
  return [
    ...(input.selectable ? [selectionColumn()] : []),
    studentColumn({ dated: false }),
    dueColumn(),
    {
      id: "amount",
      header: copyPt.amount,
      width: "narrow",
      numeric: true,
      cell: (row) => (
        <span className="font-numeric whitespace-nowrap tabular-nums">{compactAmount(row)}</span>
      ),
    },
    statusColumn(input.today),
    actionsColumn(),
  ];
}

const dueColumn = (): DataTableColumn<FinanceInstallmentRow> => ({
  id: "dueDate",
  header: copyPt.dueDate,
  width: "narrow",
  cell: (row) => (
    <span className="font-numeric whitespace-nowrap tabular-nums">
      {installmentVm(row, "").dueDate}
    </span>
  ),
});

const actionsColumn = (): DataTableColumn<FinanceInstallmentRow> => ({
  id: "actions",
  header: copyPt.actions,
  width: "narrow",
  numeric: true,
  cell: (row) => <InstallmentRowActions row={row} />,
});

function selectionColumn(): DataTableColumn<FinanceInstallmentRow> {
  return {
    id: "selection",
    header: <PaymentSelectionHeaderCheckbox />,
    width: "selection",
    cell: (row) => <PaymentSelectionCheckbox row={row} />,
  };
}

/** What an overdue charge asks for today, late fee and interest included. */
function todayColumn(): DataTableColumn<FinanceInstallmentRow> {
  return {
    id: "today",
    header: copyPt.overdue3,
    width: "narrow",
    numeric: true,
    cell: (row) => (
      <span className="font-numeric whitespace-nowrap tabular-nums">
        {row.owedTodayCents === undefined ? "—" : formatBRLFromCents(row.owedTodayCents)}
      </span>
    ),
  };
}

function conditionalColumns(
  mode: ReturnType<typeof installmentColumnMode>,
  today: string,
): DataTableColumn<FinanceInstallmentRow>[] {
  const result: DataTableColumn<FinanceInstallmentRow>[] = [];
  if (mode === "standard" || mode === "paid")
    result.push({
      id: "paid",
      header: copyPt.valuePaid,
      width: "narrow",
      numeric: true,
      cell: (row) => <InstallmentAmount row={row} column="paid" />,
    });
  if (mode === "paid")
    result.push({
      id: "paidOn",
      header: copyPt.dateOfPayment,
      width: "narrow",
      cell: (row) => (
        <span className="font-numeric whitespace-nowrap tabular-nums">
          {formatDateOnlyBR(row.paidOn ?? undefined)}
        </span>
      ),
    });
  if (mode === "standard") result.push(statusColumn(today));
  return result;
}

function InstallmentStatus({
  row,
  today,
}: {
  row: FinanceInstallmentRow;
  today: string;
}): ReactElement {
  const { badge } = installmentVm(row, today);
  return (
    <Badge variant={badge.variant} title={badge.description} className="whitespace-normal">
      {badge.label}
    </Badge>
  );
}

function statusColumn(today: string): DataTableColumn<FinanceInstallmentRow> {
  return {
    id: "status",
    header: copyPt.status,
    width: "standard",
    cell: (row) => <InstallmentStatus row={row} today={today} />,
  };
}

function PayerGroupHeader({ group, paid }: { group: PayerGroup; paid: boolean }): ReactElement {
  const summary = groupSummary(group);
  const amount = paid && "paidAmountCents" in group ? group.paidAmountCents : openCents(group);
  const waived = group.rows.every((row) => row.status === "WAIVED");
  const total = waived
    ? group.rows.reduce(
        (sum, row) => sum + Math.max(row.expectedAmountCents - row.paidAmountCents, 0),
        0,
      )
    : amount;
  const headingId = `installments-payer-${group.payer.id}`;
  return (
    <header className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-border px-4 py-2">
      <div className="flex min-w-0 items-center gap-2.5">
        <Avatar aria-hidden colorKey={group.payer.id} name={group.payer.name} size="sm" />
        <div className="min-w-0">
          <h2 id={headingId} className="break-words font-semibold text-foreground">
            {group.payer.name}
          </h2>
          <p id={`${headingId}-summary`} className="text-xs text-muted-foreground">
            {summary}
          </p>
        </div>
      </div>
      <div className="w-full shrink-0 text-right sm:ml-auto sm:w-auto">
        <span className="block text-xs text-muted-foreground">
          {groupAmountLabel(group, { paid, waived })}
        </span>
        <strong
          className={`font-numeric block font-semibold tabular-nums ${groupAmountColor(paid, waived)}`}
        >
          {formatBRLFromCents(total)}
        </strong>
      </div>
    </header>
  );
}

function groupSummary(group: PayerGroup): string {
  if (!("paidAmountCents" in group)) return overduePayerSummaryVm(group).description;
  const parcels = group.installmentCount === 1 ? "parcela" : "parcelas";
  const students = group.beneficiaries.length === 1 ? "aluno" : "alunos";
  return `${group.installmentCount} ${parcels} · ${group.beneficiaries.length} ${students}`;
}

function openCents({ owedTodayCents, collectibleBalanceCents }: PayerGroup): number {
  return owedTodayCents ?? collectibleBalanceCents;
}

function groupAmountLabel(
  { rows }: PayerGroup,
  { paid, waived }: { paid: boolean; waived: boolean },
): string {
  if (paid) return copyPt.totalPaid;
  if (waived) return copyPt.totalDispensation;
  return rows.every(({ status }) => status === "OVERDUE") ? copyPt.overdue3 : copyPt.balanceOpen;
}

function groupAmountColor(paid: boolean, waived: boolean): string {
  if (paid) return "text-success";
  return waived ? "text-muted-foreground" : "text-destructive";
}

function columnWidth(column: { width?: DataTableColumn<FinanceInstallmentRow>["width"] }): string {
  if (column.width === "selection") return "w-10";
  if (column.width === "narrow") return "w-28";
  if (column.width === "medium") return "w-48";
  if (column.width === "wide") return "w-60";
  return "w-36";
}

type GroupColumns = readonly DataTableColumn<FinanceInstallmentRow & { id: string }>[];
type GroupTableProps = {
  group: PayerGroup;
  columns: GroupColumns;
  onRowClick?: ((row: FinanceInstallmentRow) => void) | undefined;
};

function PayerGroupCard({
  group,
  columns,
  paid,
  onRowClick,
}: GroupTableProps & { paid: boolean }): ReactElement {
  const groupId = `installments-payer-${group.payer.id}`;
  return (
    <section
      aria-labelledby={groupId}
      className="contain-paint overflow-hidden rounded-lg border border-border bg-card"
      data-payer-id={group.payer.id}
      data-slot={"paidAmountCents" in group ? "payer-group" : "overdue-payer-group"}
    >
      <PayerGroupHeader group={group} paid={paid} />
      <PayerGroupTable group={group} groupId={groupId} columns={columns} onRowClick={onRowClick} />
    </section>
  );
}

function PayerGroupTable({
  group,
  groupId,
  columns,
  onRowClick,
}: GroupTableProps & { groupId: string }): ReactElement {
  return (
    <div className="overflow-x-auto scrollbar-subtle">
      <Table
        aria-labelledby={groupId}
        aria-describedby={`${groupId}-summary`}
        className="w-full table-fixed"
        density="compact"
      >
        <colgroup>
          {columns.map((column) => (
            <col key={column.id} className={columnWidth(column)} />
          ))}
        </colgroup>
        <TableHeader>
          <TableRow interactive={false}>
            {columns.map((column) => (
              <TableHead
                key={column.id}
                id={`${groupId}-column-${column.id}`}
                scope="col"
                {...(column.numeric === undefined ? {} : { numeric: column.numeric })}
              >
                {column.header}
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {group.rows.map((row) => (
            <PayerGroupRow
              key={row.installmentId}
              row={row}
              groupId={groupId}
              columns={columns}
              onRowClick={onRowClick}
            />
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

function PayerGroupRow({
  row,
  groupId,
  columns,
  onRowClick,
}: {
  row: FinanceInstallmentRow;
  groupId: string;
  columns: GroupColumns;
  onRowClick?: ((row: FinanceInstallmentRow) => void) | undefined;
}): ReactElement {
  const displayRow = { ...row, id: row.installmentId };
  return (
    <TableActionRow onActivate={onRowClick && (() => onRowClick(row))}>
      {columns.map((column) => (
        <TableCell
          key={column.id}
          headers={`${groupId}-column-${column.id}`}
          {...(column.numeric === undefined ? {} : { numeric: column.numeric })}
        >
          {column.cell(displayRow)}
        </TableCell>
      ))}
    </TableActionRow>
  );
}

export function PayerGroupsBody({
  groups,
  columns,
  paid,
  onRowClick,
}: {
  groups: PayerGroup[];
  columns: readonly DataTableColumn<FinanceInstallmentRow & { id: string }>[];
  paid: boolean;
  onRowClick?: ((row: FinanceInstallmentRow) => void) | undefined;
}): ReactNode {
  return (
    <div
      className="w-0 min-w-full space-y-3 overflow-x-hidden pb-3 pr-3"
      data-slot={
        groups[0] && "paidAmountCents" in groups[0] ? "payer-groups" : "overdue-payer-groups"
      }
    >
      {groups.map((group) => (
        <PayerGroupCard
          key={group.payer.id}
          group={group}
          columns={columns}
          paid={paid}
          onRowClick={onRowClick}
        />
      ))}
    </div>
  );
}

type TableState = {
  rows?: FinanceInstallmentRow[] | undefined;
  groups?: PayerGroup[] | undefined;
  situations?: readonly InstallmentSituation[];
  error: boolean;
  filtered: boolean;
  showGroupedSearchGuidance?: boolean;
  showOverdueSearchGuidance?: boolean;
  onRowClick?: ((row: FinanceInstallmentRow) => void) | undefined;
  onRetry: () => void;
};

export function InstallmentsTable({
  updating,
  footer,
  ...state
}: TableState & { updating: boolean; footer: ReactNode }): ReactElement {
  const today = businessDate(new Date());
  const situations = state.situations ?? [];
  const layout = useInstallmentLayout();
  const grouped = state.groups !== undefined;
  const columns = installmentColumns({ today, situations, grouped, layout });
  const paid = installmentColumnMode(situations) === "paid";
  const guidance =
    state.showGroupedSearchGuidance || state.showOverdueSearchGuidance ? (
      <p className="shrink-0 px-5 py-3 text-sm text-muted-foreground">
        {state.showOverdueSearchGuidance
          ? copyPt.displayingAllTheDuePayoutsFound
          : copyPt.displayingTheFilteredInstallmentsOfThePayersFound}
      </p>
    ) : undefined;
  if (!state.error && state.groups && state.groups.length > 0) {
    return (
      <TableContainer
        viewportBound
        footer={footer}
        className="border-0 bg-transparent"
        aria-busy={updating}
      >
        {guidance}
        <PayerGroupsBody
          groups={state.groups}
          columns={columns}
          paid={paid}
          onRowClick={state.onRowClick}
        />
      </TableContainer>
    );
  }
  const rows = state.groups ? [] : state.rows;
  return (
    <DataTable<FinanceInstallmentRow & { id: string }>
      label={copyPt.listOfReceivers}
      columns={columns}
      {...(state.onRowClick ? { onRowClick: state.onRowClick } : {})}
      state={installmentsState(state, rows)}
      updating={updating}
      footer={footer}
      beforeTable={guidance}
      onRetry={state.onRetry}
      empty={{
        title: copyPt.noReceiptsRegistered,
        description: copyPt.theReceiversWillAppearHereWhenTheyAreRegistered,
      }}
      errorTitle="Não foi possível carregar os recebíveis"
    />
  );
}

function installmentsState(
  state: TableState,
  rows: FinanceInstallmentRow[] | undefined,
): DataTableState<FinanceInstallmentRow & { id: string }> {
  if (state.error) return { kind: "error" };
  if (rows === undefined) return { kind: "loading" };
  if (rows.length === 0) return { kind: state.filtered ? "noResults" : "empty" };
  return { kind: "data", rows: rows.map((row) => ({ ...row, id: row.installmentId })) };
}
