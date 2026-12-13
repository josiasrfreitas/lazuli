"use client";
import { formatMessage } from "../../i18n/format-message";
import copyPt from "../../i18n/pt";
import { useState, type ReactElement } from "react";
import { CalendarDays, CircleCheck } from "lucide-react";

import {
  Badge,
  Checkbox,
  Pagination,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableEmpty,
  TableFilters,
  TableHead,
  TableHeader,
  TablePagination,
  TableRow,
  TableSkeleton,
  type BadgeVariant,
  type TableFilterField,
  type TableFilterOption,
} from "@lazuli/ui";

import { DesignGroup, DesignSection } from "./section";
import styles from "./design-system.module.css";

const AMOUNT_COLUMN = 3;
const FIRST_PAGE_SHOWN = 3;

type Installment = {
  id: string;
  student: string;
  due: string;
  amount: string;
  status: { label: string; variant: BadgeVariant };
};

const INSTALLMENTS: readonly Installment[] = [
  {
    id: "1",
    student: "Ana Souza",
    due: "10/08/2026",
    amount: "R$ 480,00",
    status: { label: copyPt.paidFeminine, variant: "success" },
  },
  {
    id: "2",
    student: "Bernardo Nogueira de Alencar",
    due: "05/08/2026",
    amount: "R$ 1.250,00",
    status: { label: copyPt.overdue, variant: "destructive" },
  },
  {
    id: "3",
    student: "Carla Menezes",
    due: "20/08/2026",
    amount: "R$ 320,00",
    status: { label: copyPt.upcoming, variant: "warning" },
  },
  {
    id: "4",
    student: "Diego Albuquerque",
    due: "25/08/2026",
    amount: "R$ 640,00",
    status: { label: copyPt.waivedFeminine, variant: "neutral" },
  },
];

function InstallmentHeader({ selectable = true }: { selectable?: boolean }): ReactElement {
  return (
    <TableHeader>
      <TableRow interactive={false}>
        {selectable ? (
          <TableHead className="w-12">
            <span className="sr-only">{copyPt.selection}</span>
          </TableHead>
        ) : null}
        <TableHead>{copyPt.student}</TableHead>
        <TableHead>{copyPt.dueDate}</TableHead>
        <TableHead>{copyPt.status}</TableHead>
        <TableHead numeric>{copyPt.amount}</TableHead>
      </TableRow>
    </TableHeader>
  );
}

function InstallmentTable(): ReactElement {
  const [selected, setSelected] = useState<readonly string[]>(["3"]);
  const toggle = (id: string, checked: boolean): void =>
    setSelected((current) => (checked ? [...current, id] : current.filter((it) => it !== id)));
  return (
    <div className={styles.forceHover}>
      <TableContainer
        footer={
          <TablePagination
            itemLabel={{ singular: "parcela", plural: "parcelas" }}
            page={1}
            pageCount={6}
            pageSize={4}
            totalItems={22}
          />
        }
      >
        <Table aria-label={copyPt.sampleInstallments}>
          <InstallmentHeader />
          <TableBody>
            {INSTALLMENTS.map((installment) => (
              <TableRow key={installment.id} selected={selected.includes(installment.id)}>
                <TableCell>
                  <Checkbox
                    aria-label={formatMessage(copyPt.formatSelect, installment.student)}
                    checked={selected.includes(installment.id)}
                    onCheckedChange={(checked) => toggle(installment.id, checked)}
                    size="sm"
                  />
                </TableCell>
                <TableCell>{installment.student}</TableCell>
                <TableCell>{installment.due}</TableCell>
                <TableCell>
                  <Badge variant={installment.status.variant}>{installment.status.label}</Badge>
                </TableCell>
                <TableCell numeric>{installment.amount}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </TableContainer>
    </div>
  );
}

function EmptyTable(): ReactElement {
  return (
    <TableContainer>
      <Table aria-label={copyPt.installmentsWithNoResults}>
        <InstallmentHeader selectable={false} />
        <TableBody>
          <TableEmpty colSpan={4}>{copyPt.noInstallmentCorrespondsToTheAppliedFilters}</TableEmpty>
        </TableBody>
      </Table>
    </TableContainer>
  );
}

function LoadingTable(): ReactElement {
  return (
    <TableContainer>
      <Table aria-busy="true" aria-label={copyPt.loadingInstallments}>
        <InstallmentHeader selectable={false} />
        <TableBody>
          <TableSkeleton
            columns={4}
            label={copyPt.loadingInstallmentsProgress}
            numericColumns={[AMOUNT_COLUMN]}
            rows={3}
          />
        </TableBody>
      </Table>
    </TableContainer>
  );
}

const SITUATIONS: TableFilterOption[] = [
  { id: "vencida", label: copyPt.overdue },
  { id: "a-vencer", label: copyPt.upcoming },
  { id: "paga", label: copyPt.paidFeminine },
];

function FilterBar(): ReactElement {
  const [situations, setSituations] = useState<string[]>(["vencida"]);
  const [due, setDue] = useState({ from: "", to: "" });
  const fields: TableFilterField[] = [
    {
      id: "situacao",
      label: copyPt.status,
      kind: "options",
      icon: CircleCheck,
      promoted: true,
      options: SITUATIONS,
      selected: situations,
      onChange: setSituations,
      onClear: () => setSituations([]),
    },
    {
      id: "vencimento",
      label: copyPt.dueDate,
      kind: "period",
      icon: CalendarDays,
      promoted: true,
      ...due,
      onChange: (from, to) => setDue({ from, to }),
      onClear: () => setDue({ from: "", to: "" }),
    },
  ];
  return (
    <TableFilters
      fields={fields}
      onClearAll={() => {
        setSituations([]);
        setDue({ from: "", to: "" });
      }}
    />
  );
}

function StandalonePagination(): ReactElement {
  const [page, setPage] = useState(FIRST_PAGE_SHOWN);
  return <Pagination onPageChange={setPage} page={page} pageCount={12} />;
}

export function TableSection(): ReactElement {
  return (
    <DesignSection
      id="tabelas"
      title={copyPt.tablesFiltersAndPagination}
      description={copyPt.tableHeaderRowsHoverSelectionEmptyStateAndLoading}
    >
      <DesignGroup
        title={copyPt.filterToolbar}
        note="Filtro ativo em Situação; o resumo abre os filtros ativos e o X limpa tudo."
      >
        <FilterBar />
      </DesignGroup>
      <InstallmentTable />
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="grid gap-2">
          <h3 className="text-control font-semibold">{copyPt.emptyState}</h3>
          <EmptyTable />
        </div>
        <div className="grid gap-2">
          <h3 className="text-control font-semibold">{copyPt.skeleton}</h3>
          <LoadingTable />
        </div>
      </div>
      <DesignGroup title={copyPt.pagination} note="Anterior e próxima; desabilita nas bordas.">
        <StandalonePagination />
      </DesignGroup>
    </DesignSection>
  );
}
