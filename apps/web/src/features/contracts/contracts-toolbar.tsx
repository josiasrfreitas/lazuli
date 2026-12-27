"use client";
import copyPt from "../../i18n/pt";
import { contractListInput } from "./contract-filters";
import { TableExportButton } from "~/components/table-export-button";
import { useEffect, useRef, useState, type ReactElement } from "react";
import { Plus } from "lucide-react";
import {
  Button,
  TableFilters,
  type RemoteOptionsResult,
  type TableFilterField,
  type TableFilterOption,
} from "@lazuli/ui";
import { TableSearch } from "~/components/table-search";
import { CONTRACT_SEARCH_MAX_LENGTH, type ContractFilters } from "./contract-filters";
import { trpc } from "~/lib/trpc";
import { STATUS_LABELS } from "./contract-record";

const PARTY_RESULT_LIMIT = 20;
const STATUS_OPTIONS = Object.entries(STATUS_LABELS).map(([id, label]) => ({ id, label }));
const MISSING_IDS = { CONTRACT: ["contrato"], CLASS: ["turma"], RENEWAL: ["renovacao"], NONE: [] };
type PartyRow = { id: string; name: string };
type PartyResultInput = {
  query: string;
  data: PartyRow[] | undefined;
  error: boolean;
  fetching: boolean;
  retry: () => void;
};

function partyResult(input: PartyResultInput): RemoteOptionsResult {
  const { data, error, fetching, retry } = input;
  const query = input.query.trim();
  if (!query) return { status: "idle", query: "" };
  if (error) return { status: "error", query, onRetry: retry };
  if (fetching || !data) return { status: "loading", query };
  return {
    status: "ready",
    query,
    options: data.map((row) => ({ id: row.id, label: row.name })),
    hasMore: data.length >= PARTY_RESULT_LIMIT,
  };
}

type PartiesQuery = {
  data: { payers: PartyRow[]; students: PartyRow[] } | undefined;
  isError: boolean;
  isFetching: boolean;
  refetch: () => void;
};

function lookup(input: {
  search: string;
  parties: PartiesQuery;
  kind: "payers" | "students";
}): RemoteOptionsResult {
  return partyResult({
    query: input.search,
    data: input.parties.data?.[input.kind],
    error: input.parties.isError,
    fetching: input.parties.isFetching,
    retry: () => {
      input.parties.refetch();
    },
  });
}

type PartyFieldInput = {
  id: string;
  label: string;
  selectedId: string | undefined;
  selectedOptions: TableFilterOption[];
  search: string;
  result: RemoteOptionsResult;
  onSearchChange: (value: string) => void;
  onSelectedChange: (id: string | null) => void;
};

function partyField(input: PartyFieldInput): TableFilterField {
  return {
    id: input.id,
    label: input.label,
    kind: "remote-options",
    selected: input.selectedId ? [input.selectedId] : [],
    selectedOptions: input.selectedOptions,
    search: input.search,
    result: input.result,
    onSearchChange: input.onSearchChange,
    onChange: (ids) => input.onSelectedChange(ids.at(-1) ?? null),
    onClear: () => input.onSelectedChange(null),
  };
}

type ContractPartyFiltersInput = {
  filters: ContractFilters;
  search: string;
  parties: PartiesQuery;
  payerOptions: TableFilterOption[];
  studentOptions: TableFilterOption[];
  setSearch: (value: string) => void;
};

function contractPartyFilterFields(input: ContractPartyFiltersInput): TableFilterField[] {
  const { filters, search, parties, payerOptions, studentOptions, setSearch } = input;
  return [
    partyField({
      id: "payer",
      label: copyPt.payer,
      selectedId: filters.payerId,
      selectedOptions: payerOptions,
      search,
      result: lookup({ search, parties, kind: "payers" }),
      onSearchChange: setSearch,
      onSelectedChange: (id) => filters.setFilters({ pagador: id }),
    }),
    partyField({
      id: "student",
      label: copyPt.beneficiary,
      selectedId: filters.studentId,
      selectedOptions: studentOptions,
      search,
      result: lookup({ search, parties, kind: "students" }),
      onSearchChange: setSearch,
      onSelectedChange: (id) => filters.setFilters({ beneficiario: id }),
    }),
  ];
}

function contractTermFilterField(filters: ContractFilters): TableFilterField {
  return {
    id: "term",
    label: copyPt.period,
    kind: "period",
    from: filters.startsFrom ?? "",
    to: filters.endsTo ?? "",
    onChange: (from, to) => {
      if (from && to && from > to) {
        if (from === filters.startsFrom) from = "";
        else to = "";
      }
      filters.setFilters({ vigenciaDe: from || null, vigenciaAte: to || null });
    },
    onClear: () => filters.setFilters({ vigenciaDe: null, vigenciaAte: null }),
  };
}

function missingFilterField({ missing, setFilters }: ContractFilters): TableFilterField {
  return {
    id: "missing",
    label: copyPt.contractsMissing,
    kind: "options",
    promoted: true,
    options: [
      { id: "contrato", label: copyPt.noContract },
      { id: "turma", label: copyPt.noClass },
      { id: "renovacao", label: copyPt.renewal },
    ],
    selected: MISSING_IDS[missing ?? "NONE"],
    onChange: (ids) => setFilters({ falta: ids.at(-1) ?? null }),
    onClear: () => setFilters({ falta: null }),
  };
}

function contractStatusFilterField(filters: ContractFilters): TableFilterField {
  return {
    id: "status",
    label: copyPt.status,
    kind: "options",
    promoted: true,
    options: STATUS_OPTIONS,
    selected: filters.status ? [filters.status] : [],
    onChange: (ids) => filters.setFilters({ situacao: ids.at(-1) ?? null }),
    onClear: () => filters.setFilters({ situacao: null }),
  };
}

function useContractFilterFields(filters: ContractFilters): TableFilterField[] {
  const [search, setSearch] = useState("");
  const parties = trpc.finance.searchContractParties.useQuery(
    { query: search.trim() },
    { enabled: search.trim().length > 0 },
  );
  const payer = trpc.finance.searchContractParties.useQuery(
    { query: filters.payerId ?? "" },
    { enabled: Boolean(filters.payerId) },
  );
  const student = trpc.finance.searchContractParties.useQuery(
    { query: filters.studentId ?? "" },
    { enabled: Boolean(filters.studentId) },
  );
  return [
    {
      id: "followUp",
      label: copyPt.reEnrollmentsAndMaterials,
      kind: "options",
      promoted: true,
      options: [
        { id: "rematriculas-e-materiais", label: copyPt.reEnrollmentsAndMaterialsUpTo60Days },
      ],
      selected: filters.followUp ? ["rematriculas-e-materiais"] : [],
      onChange: (ids) => filters.setFilters({ acompanhamento: ids.at(-1) ?? null }),
      onClear: () => filters.setFilters({ acompanhamento: null }),
    },
    ...contractPartyFilterFields({
      filters,
      search,
      parties,
      payerOptions: (payer.data?.payers ?? []).map((row) => ({ id: row.id, label: row.name })),
      studentOptions: (student.data?.students ?? []).map((row) => ({
        id: row.id,
        label: row.name,
      })),
      setSearch,
    }),
    {
      id: "material",
      label: copyPt.acquisitionOfMaterial,
      kind: "options",
      options: [
        { id: "ACQUIRED", label: copyPt.withRegisteredAcquisition },
        { id: "PLANNED", label: copyPt.contractsBookToBuy },
        { id: "TO_SET", label: copyPt.bookToSet },
      ],
      selected: filters.materialState ? [filters.materialState] : [],
      onChange: (ids) => filters.setFilters({ material: ids.at(-1) ?? null }),
      onClear: () => filters.setFilters({ material: null }),
    },
    missingFilterField(filters),
    contractTermFilterField(filters),
    contractStatusFilterField(filters),
    {
      id: "scheduleType",
      label: copyPt.format2,
      kind: "options",
      promoted: true,
      options: [
        { id: "REGULAR", label: copyPt.regular },
        { id: "PERSONALIZED", label: "PPT" },
        { id: "VIP", label: "VIP" },
      ],
      selected: filters.scheduleType ? [filters.scheduleType] : [],
      onChange: (ids) => filters.setFilters({ modalidade: ids.at(-1) ?? null }),
      onClear: () => filters.setFilters({ modalidade: null }),
    },
  ];
}

function ContractSearch({ filters }: { filters: ContractFilters }): ReactElement {
  return (
    <div className="w-56 min-w-40 flex-1 max-sm:order-first max-sm:w-auto max-sm:basis-full sm:max-w-64">
      <TableSearch
        label={copyPt.searchContractPerStudentOrPayer}
        placeholder={copyPt.searchStudentOrPayer}
        maxLength={CONTRACT_SEARCH_MAX_LENGTH}
        value={filters.search}
        onCommit={(search) => filters.setFilters({ busca: search || null })}
      />
    </div>
  );
}

/** The width from which each filter fits in the row with its count, the search and the action. */
const INLINE_FROM: Record<string, number> = {
  missing: 760,
  followUp: 960,
  status: 1080,
  scheduleType: 1240,
};

export function ContractsToolbar({
  filters,
  onNew,
}: {
  filters: ContractFilters;
  onNew: () => void;
}): ReactElement {
  const fields = useContractFilterFields(filters);
  const toolbar = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const node = toolbar.current;
    if (!node) return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setWidth(entry.contentRect.width);
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  const visibleFields = fields.map((field) => ({
    ...field,
    promoted: width >= (INLINE_FROM[field.id] ?? Infinity),
  }));
  return (
    <div ref={toolbar} className="flex w-full min-w-0 items-center gap-2 py-1">
      <div className="ml-auto flex min-w-0 flex-1 items-center justify-end gap-2 max-sm:flex-wrap">
        <TableExportButton
          source={{ listing: "Contratos", filters: contractListInput(filters) }}
          fields={fields}
          search={filters.search}
        />
        <ContractSearch filters={filters} />
        <TableFilters
          activeMenu={false}
          fields={visibleFields}
          onClearAll={() =>
            filters.setFilters({
              material: null,
              acompanhamento: null,
              pagador: null,
              beneficiario: null,
              vigenciaDe: null,
              vigenciaAte: null,
              modalidade: null,
              situacao: null,
              falta: null,
            })
          }
        />
        <Button className="shrink-0 max-sm:ml-auto" onClick={onNew} size="sm">
          <Plus aria-hidden="true" className="size-4" />
          {copyPt.ledgerNewEnrollment}
        </Button>
      </div>
    </div>
  );
}
