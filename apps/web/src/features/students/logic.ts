"use client";
import copyPt from "../../i18n/pt";
import { useCallback, useEffect } from "react";

import { keepPreviousData } from "@tanstack/react-query";
import { parseAsString, useQueryStates } from "nuqs";
import { useStaffAccess } from "~/lib/staff-access-context";
import { studentPendingKindsFor } from "./pending-columns";

import {
  MINOR_GUARDIAN_REQUIRES_CONTACT_MESSAGE,
  MINOR_REQUIRES_GUARDIAN_MESSAGE,
  civilDateSchema,
  z,
  studentPaginationPolicy,
  studentSituationSchema,
  type StudentListInput,
  type StudentListOutput,
  type StudentPendingMatch,
} from "@lazuli/validators";

import { trpc, type ClientError, type QueryResult } from "~/lib/trpc";
import { useUrlPagination } from "~/lib/pagination";

import type { NewStudentErrors, NewStudentFieldName } from "./new-student/reducer";
import type { StudentCreateInput } from "./new-student/finance-model";

/**
 * Client state of the listing: filters live in the URL (nuqs) so a filtered
 * view survives refresh and can be shared; data comes through the tRPC hooks.
 * This module is the feature's only import point of both.
 */

const searchParamsConfig = {
  status: parseAsString,
  busca: parseAsString.withDefault(""),
  situacoes: parseAsString,
  modalidade: parseAsString,
  pendencias: parseAsString,
  pendenciasModo: parseAsString,
  bolsa: parseAsString,
  faixaEtaria: parseAsString,
  turmas: parseAsString,
  professores: parseAsString,
  cadastroDe: parseAsString,
  cadastroAte: parseAsString,
  rematricula: parseAsString,
};

export type StudentFilterPatch = Partial<{
  pending: string | null;
  /** `"all"` is stored as `pendenciasModo=todas`; any other value restores the default. */
  pendingMatch: StudentPendingMatch | null;
  situations: string | null;
  scheduleType: string | null;
  scholarship: string | null;
  ageRanges: string | null;
  classIds: string | null;
  teacherIds: string | null;
  registeredFrom: string | null;
  registeredTo: string | null;
  reenrollment: string | null;
}>;

function ids(value: string | null): string[] {
  return value?.split(",").filter(Boolean) ?? [];
}

const PENDING_MATCH_ALL_PARAM = "todas";
/** `rematricula=pendente`: who has not answered for the next semester, as the Início counts. */
export const PENDING_REENROLLMENT_PARAM = "pendente";
const uuidSchema = z.string().uuid();
const MAX_FILTER_IDS = 50;
const SEARCH_MAX_LENGTH = 80;

export function filterIdsFromUrl(value: string | null): string[] {
  return [...new Set(ids(value).filter((id) => uuidSchema.safeParse(id).success))].slice(
    0,
    MAX_FILTER_IDS,
  );
}

function validDate(value: string | null): string {
  return value && civilDateSchema.safeParse(value).success ? value : "";
}

function studentSituations(
  status: string | null,
  selected: string | null,
): NonNullable<StudentListInput["situations"]> {
  if (selected) return filterValues(selected, studentSituationSchema.options);
  if (status === "ativos") return ["active"];
  if (status === "inativos") return ["inactive", "suspended", "completed", "dropped"];
  return [];
}

const FILTER_URL_PARAMS = {
  pending: "pendencias",
  situations: "situacoes",
  scheduleType: "modalidade",
  scholarship: "bolsa",
  ageRanges: "faixaEtaria",
  classIds: "turmas",
  teacherIds: "professores",
  registeredFrom: "cadastroDe",
  registeredTo: "cadastroAte",
  reenrollment: "rematricula",
} as const satisfies Record<Exclude<keyof StudentFilterPatch, "pendingMatch">, string>;

function studentFilterUrlPatch(patch: StudentFilterPatch): Record<string, string | null> {
  const params: Record<string, string | null> = {};
  for (const [key, param] of Object.entries(FILTER_URL_PARAMS)) {
    const value = patch[key as keyof typeof FILTER_URL_PARAMS];
    if (value !== undefined) params[param] = value;
  }
  if (patch.pendingMatch !== undefined) {
    params.pendenciasModo = patch.pendingMatch === "all" ? PENDING_MATCH_ALL_PARAM : null;
  }
  return params;
}

function filterValues<const T extends string>(value: string | null, allowed: readonly T[]): T[] {
  return [...new Set(ids(value).filter((item): item is T => allowed.includes(item as T)))];
}

export type StudentsFilters = {
  pending: NonNullable<StudentListInput["pending"]>;
  pendingMatch: StudentPendingMatch;
  situations: NonNullable<StudentListInput["situations"]>;
  scheduleType: "REGULAR" | "PERSONALIZED" | "VIP" | undefined;
  scholarship: Array<"scholarship" | "regular">;
  ageRanges: Array<"under13" | "teen" | "adult">;
  classIds: string[];
  teacherIds: string[];
  registeredFrom: string;
  registeredTo: string;
  pendingReenrollment: boolean;
  search: string;
  page: number;
  pageSize: StudentListInput["pageSize"];
  setFilters: (patch: StudentFilterPatch) => void;
  setSearch: (value: string) => void;
  setPage: (value: number) => void;
  setPageSize: (value: number) => void;
};

/** Filters live in the URL; changing one resets the page. */
export function useStudentsFilters(): StudentsFilters {
  const access = useStaffAccess();
  const [params, setParams] = useQueryStates(searchParamsConfig);
  const pagination = useUrlPagination(studentPaginationPolicy);
  const registeredFrom = validDate(params.cadastroDe);
  const registeredTo = validDate(params.cadastroAte);
  const invalidPeriod = Boolean(registeredFrom && registeredTo && registeredFrom > registeredTo);
  useEffect(() => {
    if (params.status !== "ativos" && params.status !== "inativos") return;
    void setParams({
      status: null,
      situacoes: params.situacoes ?? studentSituations(params.status, null).join(","),
    });
  }, [params.status, params.situacoes, setParams]);
  const setSearch = useCallback(
    (value: string) => {
      void setParams({ busca: value === "" ? null : value });
      pagination.setPage(1);
    },
    [pagination, setParams],
  );

  return {
    // A finance pending in a shared link is dropped for a profile the API would refuse.
    pending: filterValues(
      params.pendencias,
      studentPendingKindsFor(access.can("contracts-receivables")),
    ),
    pendingMatch: params.pendenciasModo === PENDING_MATCH_ALL_PARAM ? "all" : "any",
    situations: studentSituations(params.status, params.situacoes),
    scheduleType:
      params.modalidade === "REGULAR" ||
      params.modalidade === "PERSONALIZED" ||
      params.modalidade === "VIP"
        ? params.modalidade
        : undefined,
    scholarship: access.can("contracts-receivables")
      ? filterValues(params.bolsa, ["scholarship", "regular"])
      : [],
    ageRanges: filterValues(params.faixaEtaria, ["under13", "teen", "adult"]),
    classIds: filterIdsFromUrl(params.turmas),
    teacherIds: filterIdsFromUrl(params.professores),
    registeredFrom: invalidPeriod ? "" : registeredFrom,
    registeredTo: invalidPeriod ? "" : registeredTo,
    pendingReenrollment: params.rematricula === PENDING_REENROLLMENT_PARAM,
    search: params.busca.slice(0, SEARCH_MAX_LENGTH),
    page: pagination.page,
    pageSize: pagination.pageSize,
    setFilters: (patch) => {
      void setParams(studentFilterUrlPatch(patch));
      pagination.setPage(1);
    },
    setSearch,
    setPage: pagination.setPage,
    setPageSize: pagination.setPageSize,
  };
}

type StudentsListQueryInput = Pick<
  StudentsFilters,
  | "pending"
  | "pendingMatch"
  | "situations"
  | "scheduleType"
  | "scholarship"
  | "ageRanges"
  | "classIds"
  | "teacherIds"
  | "registeredFrom"
  | "registeredTo"
  | "pendingReenrollment"
  | "search"
  | "page"
  | "pageSize"
>;

export function useStudentFilterOptions(
  kind: "class" | "teacher",
  options: {
    search: string;
    initial?: { data: Array<{ id: string; label: string }>; updatedAt: number } | undefined;
  },
): QueryResult<Array<{ id: string; label: string }>> {
  const { search, initial } = options;
  return trpc.students.listFilterOptions.useQuery(
    { kind, search },
    {
      enabled: kind === "class" || search.trim().length > 0,
      ...(kind === "class" && search === "" && initial
        ? { initialData: initial.data, initialDataUpdatedAt: initial.updatedAt }
        : {}),
    },
  );
}

export function useSelectedStudentFilterOptions(
  kind: "class" | "teacher",
  ids: string[],
): QueryResult<Array<{ id: string; label: string }>> {
  return trpc.students.listFilterOptions.useQuery({ kind, ids }, { enabled: ids.length > 0 });
}

export type StudentsListQuery = QueryResult<StudentListOutput>;

export type ServerRejection = { errors: NewStudentErrors; formError: string | null };

/** Server field key → wizard field. `guardian` is nested; its errors land on the name. */
const FIELD_BY_SERVER_KEY = new Map<string, NewStudentFieldName>([
  ["fullName", "fullName"],
  ["phone", "phone"],
  ["email", "email"],
  ["birthDate", "birthDate"],
  ["rg", "rg"],
  ["cpf", "cpf"],
  ["guardian", "guardianName"],
]);

const CREATE_FAILED_MESSAGE = copyPt.unableToCreateStudentTryAgain;

function zodFieldErrors(error: ClientError): NewStudentErrors {
  const entries: [NewStudentFieldName, string][] = [];

  for (const [key, messages] of Object.entries(error.data?.zodError?.fieldErrors ?? {})) {
    const field = FIELD_BY_SERVER_KEY.get(key);
    const message = messages?.[0];

    if (field !== undefined && message !== undefined) {
      entries.push([field, message]);
    }
  }

  return Object.fromEntries(entries);
}

function businessRuleErrors(message: string): NewStudentErrors {
  if (message === MINOR_REQUIRES_GUARDIAN_MESSAGE) {
    return { guardianName: message };
  }

  if (message === MINOR_GUARDIAN_REQUIRES_CONTACT_MESSAGE) {
    return { guardianPhone: message };
  }

  return {};
}

/** A refused field this form does not show is still named; anything else is a failure. */
function refusalOf(error: ClientError): string {
  const zodError = error.data?.zodError;
  return zodError && Object.keys(zodError.fieldErrors).length > 0
    ? error.message
    : CREATE_FAILED_MESSAGE;
}

/**
 * Maps a `students.create` rejection to wizard fields: zod issues by field
 * name, the two guardian business rules by their exact messages, anything
 * else as a form-level error.
 */
export function serverRejectionFor(error: ClientError): ServerRejection {
  const errors = { ...zodFieldErrors(error), ...businessRuleErrors(error.message) };

  return { errors, formError: Object.keys(errors).length > 0 ? null : refusalOf(error) };
}

export type CreateStudentHandlers = {
  onCreated: (id: string) => void;
  onRejected: (rejection: ServerRejection) => void;
};

export type CreateStudent = {
  create: (input: StudentCreateInput) => void;
  isPending: boolean;
};

/** Creating invalidates the listing, so the new student shows up in the table. */
export function useCreateStudent(handlers: CreateStudentHandlers): CreateStudent {
  const utils = trpc.useUtils();
  const mutation = trpc.students.create.useMutation({
    onSuccess: async (created) => {
      await utils.students.list.invalidate();
      handlers.onCreated(created.id);
    },
    onError: (error) => {
      handlers.onRejected(serverRejectionFor(error));
    },
  });

  return {
    create: (input) => {
      mutation.mutate(input);
    },
    isPending: mutation.isPending,
  };
}

/** Previous rows stay on screen while a page or filter change is in flight. */
export function useStudentsList(
  filters: StudentsListQueryInput,
  initial?: { data: StudentListOutput; updatedAt: number },
): StudentsListQuery {
  return trpc.students.list.useQuery(studentListInput(filters), {
    placeholderData: keepPreviousData,
    ...(initial ? { initialData: initial.data, initialDataUpdatedAt: initial.updatedAt } : {}),
  });
}

/** "Todas" only narrows with two or more pendings; otherwise the default "any" applies. */
function pendingMatchInput(
  filters: Pick<StudentsListQueryInput, "pending" | "pendingMatch">,
): Pick<StudentListInput, "pendingMatch"> {
  return filters.pending.length > 1 && filters.pendingMatch === "all"
    ? { pendingMatch: "all" }
    : {};
}

export function studentListInput(filters: StudentsListQueryInput): StudentListInput {
  return {
    page: filters.page,
    pageSize: filters.pageSize,
    status: "all",
    scheduleType: filters.scheduleType,
    pending: filters.pending,
    ...pendingMatchInput(filters),
    search: filters.search === "" ? undefined : filters.search,
    ...(filters.situations.length > 0 ? { situations: filters.situations } : {}),
    ...(filters.scholarship.length > 0 ? { scholarship: filters.scholarship } : {}),
    ...(filters.ageRanges.length > 0 ? { ageRanges: filters.ageRanges } : {}),
    ...(filters.classIds.length > 0 ? { classIds: filters.classIds } : {}),
    ...(filters.teacherIds.length > 0 ? { teacherIds: filters.teacherIds } : {}),
    ...(filters.registeredFrom ? { registeredFrom: filters.registeredFrom } : {}),
    ...(filters.registeredTo ? { registeredTo: filters.registeredTo } : {}),
    ...(filters.pendingReenrollment ? { pendingReenrollment: true } : {}),
  };
}
