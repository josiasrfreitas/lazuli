"use client";
import copyPt from "../../i18n/pt";
import { TableExportButton } from "~/components/table-export-button";
import { type ReactElement } from "react";
import { CircleCheck, Tags } from "lucide-react";
import { TableFilters, type TableFilterField } from "@lazuli/ui";
import { orderKindSchema } from "@lazuli/validators";
import { TableSearch } from "~/components/table-search";
import { trpc } from "~/lib/trpc";
import { useCompactColumns } from "~/lib/use-compact-columns";
import {
  queryInput,
  INSTALLMENT_STATUSES,
  INSTALLMENT_STATUS_LABELS,
  SEARCH_MAX_LENGTH,
  situationPatch,
  type InstallmentFilters,
  type InstallmentFilterPatch,
} from "./filters";
import { originLabel } from "./view-model";

function SearchField({
  search,
  onSearch,
}: {
  search: string;
  onSearch: (value: string) => void;
}): ReactElement {
  return (
    <div className="min-w-40 flex-1 sm:w-44 sm:flex-none lg:w-64 2xl:w-80">
      <TableSearch
        label={copyPt.searchStudentOrPayer}
        placeholder={copyPt.searchStudentOrPayer}
        maxLength={SEARCH_MAX_LENGTH}
        value={search}
        onCommit={onSearch}
      />
    </div>
  );
}

function situationField(input: {
  filters: InstallmentFilters;
  onFilters: (patch: InstallmentFilterPatch) => void;
}): TableFilterField {
  return {
    id: "situations",
    label: copyPt.status,
    kind: "options",
    icon: CircleCheck,
    promoted: true,
    options: INSTALLMENT_STATUSES.map((id) => ({
      id,
      label: INSTALLMENT_STATUS_LABELS[id],
    })),
    selected: input.filters.status === "vencidas" ? ["OVERDUE"] : input.filters.situations,
    onChange: (values) => input.onFilters(situationPatch(values)),
    onClear: () => input.onFilters(situationPatch([])),
  };
}

function dueField(input: {
  filters: InstallmentFilters;
  onFilters: (patch: InstallmentFilterPatch) => void;
}): TableFilterField {
  return {
    id: "due",
    label: copyPt.dueDate,
    kind: "period",
    promoted: true,
    from: input.filters.dueFrom,
    to: input.filters.dueTo,
    onChange: (from, to) => {
      if (from && to && from > to) {
        if (from === input.filters.dueFrom) from = "";
        else to = "";
      }
      input.onFilters({ dueFrom: from || null, dueTo: to || null });
    },
    onClear: () => input.onFilters({ dueFrom: null, dueTo: null }),
  };
}

function originField(input: {
  filters: InstallmentFilters;
  onFilters: (patch: InstallmentFilterPatch) => void;
}): TableFilterField {
  return {
    id: "origins",
    label: copyPt.source2,
    kind: "options",
    icon: Tags,
    promoted: true,
    options: orderKindSchema.options.map((id) => ({ id, label: originLabel(id) })),
    selected: input.filters.origins,
    onChange: (values) => input.onFilters({ origins: values.join(",") || null }),
    onClear: () => input.onFilters({ origins: null }),
  };
}

function amountField(input: {
  filters: InstallmentFilters;
  onFilters: (patch: InstallmentFilterPatch) => void;
}): TableFilterField {
  return {
    id: "amount",
    label: copyPt.valueR,
    kind: "amount",
    from: input.filters.amountFrom,
    to: input.filters.amountTo,
    onChange: (from, to) => {
      if (from && to && Number(from) > Number(to)) {
        if (from === input.filters.amountFrom) from = "";
        else to = "";
      }
      input.onFilters({ amountFrom: from || null, amountTo: to || null });
    },
    onClear: () => input.onFilters({ amountFrom: null, amountTo: null }),
  };
}

export function InstallmentsControls({
  search,
  filters,
  payerName,
  onSearch,
  onFilters,
}: {
  search: string;
  filters: InstallmentFilters;
  /** The payer the list is filtered by, named by its own rows. */
  payerName: string | undefined;
  onSearch: (value: string) => void;
  onFilters: (patch: InstallmentFilterPatch) => void;
}): ReactElement {
  const student = trpc.students.byId.useQuery(
    { id: filters.studentId ?? "" },
    { enabled: Boolean(filters.studentId) },
  );
  const compact = useCompactColumns();
  const filterFields = [
    ...studentFilterFields({ filters, onFilters, studentName: student.data?.contact.fullName }),
    ...payerFilterFields({ filters, onFilters, payerName }),
    situationField({ filters, onFilters }),
    originField({ filters, onFilters }),
    dueField({ filters, onFilters }),
    amountField({ filters, onFilters }),
  ].map((field) => (compact ? { ...field, promoted: false } : field));
  return (
    <div className="flex flex-wrap items-center gap-2 2xl:gap-3">
      <TableExportButton
        source={{ listing: "Recebíveis", filters: queryInput(filters) }}
        fields={filterFields}
        search={search}
      />
      <SearchField search={search} onSearch={onSearch} />
      <TableFilters
        fields={filterFields}
        onClearAll={() =>
          onFilters({
            studentId: null,
            payerId: null,
            status: null,
            situations: null,
            origins: null,
            dueFrom: null,
            dueTo: null,
            amountFrom: null,
            amountTo: null,
          })
        }
      />
    </div>
  );
}

function payerFilterFields({
  filters,
  onFilters,
  payerName,
}: {
  filters: InstallmentFilters;
  onFilters: (patch: InstallmentFilterPatch) => void;
  payerName: string | undefined;
}): TableFilterField[] {
  if (!filters.payerId) return [];
  return [
    {
      id: "payer",
      label: copyPt.payer,
      kind: "options",
      promoted: true,
      options: [{ id: filters.payerId, label: payerName ?? copyPt.blocksSelectedPayer }],
      selected: [filters.payerId],
      onChange: (values) => onFilters({ payerId: values[0] ?? null }),
      onClear: () => onFilters({ payerId: null }),
    },
  ];
}

function studentFilterFields({
  filters,
  onFilters,
  studentName,
}: {
  filters: InstallmentFilters;
  onFilters: (patch: InstallmentFilterPatch) => void;
  studentName: string | undefined;
}): TableFilterField[] {
  if (!filters.studentId) return [];
  return [
    {
      id: "student",
      label: copyPt.student,
      kind: "options",
      promoted: true,
      options: [{ id: filters.studentId, label: studentName ?? copyPt.selectedStudent }],
      selected: [filters.studentId],
      onChange: (values) => onFilters({ studentId: values[0] ?? null }),
      onClear: () => onFilters({ studentId: null }),
    },
  ];
}
