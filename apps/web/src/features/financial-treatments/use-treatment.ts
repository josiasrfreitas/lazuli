"use client";
import { formatMessage } from "../../i18n/format-message";
import copyPt from "../../i18n/pt";
import { useRef, useState, type RefObject } from "react";
import type { RouterOutputs } from "@lazuli/api";
import { saoPauloDateOnly } from "@lazuli/domain";
import type { FinancialTreatmentPreview } from "@lazuli/validators";
import { firstTwoNames, formatBRLFromCents as money } from "~/lib/format";
import { positionedChargeLabel } from "~/features/installments/payment/payment-lines";
import { parseDateBR } from "~/lib/masks";
import { trpc } from "~/lib/trpc";
import { useScrollToError } from "~/lib/scroll-to-error";
import {
  treatmentLimit,
  treatmentReduction,
  treatmentRequest,
  type TreatmentErrors,
  type TreatmentMode,
} from "./treatment-request";
import { TreatmentConfirmation } from "./treatment-confirmation";

export type TreatmentRow = RouterOutputs["finance"]["treatmentInstallments"]["rows"][number];
type TreatmentPreview = RouterOutputs["finance"]["previewTreatment"];
type Available = {
  isPending: boolean;
  isError: boolean;
  hasNextPage: boolean;
  isFetchingNextPage: boolean;
  fetchNextPage: () => Promise<void>;
  /** Answers with what the installments are worth now. */
  refetch: () => Promise<TreatmentRow[]>;
};
export type TreatmentState = {
  available: Available;
  rows: TreatmentRow[];
  chosen: TreatmentRow[];
  /** What the list shows: unticking one that opened with the form keeps it at hand. */
  visible: TreatmentRow[];
  selected: string[];
  showAll: boolean;
  mode: TreatmentMode;
  amounts: Record<string, number | null>;
  suspension: boolean;
  suspensionOnly: boolean;
  until: string;
  /** The typed date, once it is one the agreement can use. */
  validUntil: string | null;
  reason: string;
  errors: TreatmentErrors;
  error: string | undefined;
  pending: boolean;
  uncertain: boolean;
  isLocked: () => boolean;
  body: RefObject<HTMLDivElement | null>;
  balance: number;
  charges: number;
  /** Owed besides the charges, and still owed whatever is forgiven; it waits for a new date. */
  lateFee: number;
  /** What the choice on screen forgives, over every chosen installment. */
  reduction: number;
  /** Something changes: a reduction or a new due date. */
  acts: boolean;
  submit: () => Promise<void>;
  toggle: (id: string, checked: boolean) => void;
  toggleAll: (checked: boolean) => void;
  toggleShowAll: () => void;
  changeMode: (value: TreatmentMode) => void;
  changeAmount: (id: string, value: number | null) => void;
  changeSuspension: (value: boolean) => void;
  changeUntil: (value: string) => void;
  changeReason: (value: string) => void;
};
function useTreatmentRows(
  { studentId, initialIds }: { studentId: string | undefined; initialIds: string[] },
  showAll: boolean,
): { available: Available; rows: TreatmentRow[] } {
  const query = trpc.finance.treatmentInstallments.useInfiniteQuery(
    studentId ? { studentId } : { installmentIds: initialIds },
    { getNextPageParam: (page) => page.nextCursor, staleTime: 0 },
  );
  const initial = trpc.finance.treatmentInstallments.useQuery(
    { studentId, installmentIds: initialIds },
    { enabled: initialIds.length > 0, staleTime: 0 },
  );
  const opened = initial.data?.rows ?? [];
  const others = useOtherInstallments(studentId ? [] : opened, showAll);
  const listed = query.data?.pages.flatMap((page) => page.rows) ?? [];
  const rows = treatmentList([...opened, ...listed, ...others.rows]);
  return {
    rows,
    available: {
      hasNextPage: query.hasNextPage,
      isFetchingNextPage: query.isFetchingNextPage,
      fetchNextPage: async () => {
        await query.fetchNextPage();
      },
      isPending: query.isPending || (initialIds.length > 0 && initial.isPending),
      isError: [query, initial, others].some((source) => source.isError),
      refetch: async () => {
        const [page, ticked, rest] = await Promise.all([
          query.refetch(),
          initialIds.length > 0 ? initial.refetch() : undefined,
          others.refetch(),
        ]);
        return treatmentList([
          ...(ticked?.data?.rows ?? []),
          ...(page.data?.pages.flatMap((entry) => entry.rows) ?? []),
          ...rest,
        ]);
      },
    },
  };
}
/** Each installment once. A batch has several students; each one's installments stay together. */
function treatmentList(rows: TreatmentRow[]): TreatmentRow[] {
  return [...new Map(rows.map((row) => [row.id, row])).values()].toSorted(
    (left, right) =>
      left.party.name.localeCompare(right.party.name, "pt-BR") ||
      left.party.key.localeCompare(right.party.key) ||
      left.dueDate.localeCompare(right.dueDate),
  );
}
/**
 * Opened from the table, the form knows the installments ticked there; "others" are the overdue
 * ones of the same students.
 */
function useOtherInstallments(
  rows: TreatmentRow[],
  enabled: boolean,
): { rows: TreatmentRow[]; isError: boolean; refetch: () => Promise<TreatmentRow[]> } {
  const queries = trpc.useQueries((client) =>
    partyStudents(rows).map((studentId) =>
      client.finance.treatmentInstallments({ studentId }, { enabled, staleTime: 0 }),
    ),
  );
  return {
    rows: queries.flatMap((query) => query.data?.rows ?? []),
    isError: queries.some((query) => query.isError),
    refetch: async () => {
      if (!enabled) return [];
      const answers = await Promise.all(queries.map((query) => query.refetch()));
      return answers.flatMap((answer) => answer.data?.rows ?? []);
    },
  };
}
/** A party is its students' ids joined by ":"; a sale without students is keyed by its payer. */
function partyStudents(rows: TreatmentRow[]): string[] {
  const keys = rows.map((row) => row.party.key).filter((key) => !key.startsWith("payer:"));
  return [...new Set(keys.flatMap((key) => key.split(":")))];
}
function useTreatmentDraft(initialIds: string[]): {
  selected: string[];
  setSelected: (ids: string[] | ((current: string[]) => string[])) => void;
  mode: TreatmentMode;
  setMode: (value: TreatmentMode) => void;
  amounts: Record<string, number | null>;
  setAmounts: (
    value: (current: Record<string, number | null>) => Record<string, number | null>,
  ) => void;
  suspend: boolean;
  setSuspend: (value: boolean) => void;
  until: string;
  setUntil: (value: string) => void;
  reason: string;
  setReason: (value: string) => void;
} {
  const [selected, setSelected] = useState(initialIds);
  const [mode, setMode] = useState<TreatmentMode>("keep");
  const [amounts, setAmounts] = useState<Record<string, number | null>>({});
  const [suspend, setSuspend] = useState(false);
  const [until, setUntil] = useState("");
  const [reason, setReason] = useState("");
  return {
    selected,
    setSelected,
    mode,
    setMode,
    amounts,
    setAmounts,
    suspend,
    setSuspend,
    until,
    setUntil,
    reason,
    setReason,
  };
}
type Draft = Parameters<typeof treatmentRequest>[0];
type TreatmentFlow = {
  error: string | undefined;
  pending: boolean;
  uncertain: boolean;
  isLocked: () => boolean;
  body: RefObject<HTMLDivElement | null>;
  errors: TreatmentErrors;
  clear: (...names: string[]) => void;
  submit: (draft: Draft) => Promise<void>;
};
type Confirmation = {
  save: ReturnType<typeof trpc.finance.confirmTreatment.useMutation>;
  attempt: TreatmentConfirmation;
  uncertain: boolean;
};
function useTreatmentConfirmation(input: {
  refetch: () => Promise<TreatmentRow[]>;
  onClose: () => void;
  onConfirmed: (() => void) | undefined;
}): Confirmation {
  const utils = trpc.useUtils();
  const [attempt] = useState(() => new TreatmentConfirmation());
  const [uncertain, setUncertain] = useState(false);
  const save = trpc.finance.confirmTreatment.useMutation({
    onSuccess: () => {
      attempt.complete();
      setUncertain(false);
      void Promise.all([utils.finance.invalidate(), utils.students.list.invalidate()]);
      input.onConfirmed?.();
      input.onClose();
    },
    onError: (error) => {
      attempt.reject(error.data?.code);
      setUncertain(attempt.uncertain);
    },
  });
  return { save, attempt, uncertain };
}

const withoutErrors = (errors: TreatmentErrors, names: string[]): TreatmentErrors =>
  Object.fromEntries(Object.entries(errors).filter(([key]) => !names.includes(key)));

/** Refused for good: show what the installments are worth now and say which one changed. */
function reloadAction(
  refetch: Available["refetch"],
  setError: (error: string) => void,
): (draft: Draft, otherwise: string) => Promise<void> {
  return async (draft, otherwise) => {
    setError(otherwise);
    const changes = balanceChanges(draft.chosen, await refetch());
    if (changes) setError(changes);
  };
}

/** Which installments on screen are worth something else now, in words; none when all agree. */
function balanceChanges(shown: TreatmentRow[], current: TreatmentRow[]): string | null {
  const now = new Map(current.map((row) => [row.id, row]));
  const changes = shown.flatMap((row) => {
    const fresh = now.get(row.id);
    if (!fresh || fresh.balanceCents === row.balanceCents) return [];
    return [
      formatMessage(
        copyPt.formatTreatmentBalanceChanged,
        `${positionedChargeLabel(row)} (${firstTwoNames(row.party.name)})`,
        money(row.balanceCents),
        money(fresh.balanceCents),
      ),
    ];
  });
  if (changes.length === 0) return null;
  return [...changes, copyPt.treatmentCheckAgain].join(" ");
}

/** The server must agree with every number on screen before anything is written. */
export function previewMatches(preview: TreatmentPreview, draft: Draft): boolean {
  const shown = new Map(draft.chosen.map((row) => [row.id, row]));
  return (
    preview.lines.length === shown.size &&
    preview.lines.every((line) => {
      const row = shown.get(line.installmentId);
      return (
        row !== undefined &&
        line.balanceCents === row.balanceCents &&
        line.chargesCents === row.chargesCents &&
        line.reductionCents === treatmentReduction(row, draft)
      );
    })
  );
}

function useTreatmentFlow(input: Parameters<typeof useTreatmentConfirmation>[0]): TreatmentFlow {
  const utils = trpc.useUtils();
  const [error, setError] = useState<string>();
  const [errors, setErrors] = useState<TreatmentErrors>({});
  const [loading, setLoading] = useState(false);
  const checking = useRef(false);
  const [revision, setRevision] = useState(0);
  const body = useScrollToError(revision);
  const { save, attempt, uncertain } = useTreatmentConfirmation(input);

  const reload = reloadAction(input.refetch, setError);
  const send = (command: Parameters<typeof save.mutate>[0], draft: Draft): void =>
    save.mutate(command, {
      onError: (failure) => {
        if (!attempt.uncertain) void reload(draft, failure.message);
      },
    });
  const confirm = async (draft: Draft, request: FinancialTreatmentPreview): Promise<void> => {
    const preview = await utils.finance.previewTreatment.fetch(request, { staleTime: 0 });
    if (!previewMatches(preview, draft)) {
      await reload(draft, copyPt.treatmentValuesChanged);
      return;
    }
    const command = attempt.begin({
      ...request,
      reason: draft.reason.trim(),
      version: preview.version,
      commandId: crypto.randomUUID(),
    });
    if (command) send(command, draft);
  };
  return {
    error: uncertain
      ? copyPt.couldNotConfirmResultCheckConfirmationOrClosingAgreement
      : (error ?? save.error?.message),
    uncertain,
    isLocked: () => checking.current || attempt.locked,
    pending: loading || save.isPending,
    body,
    errors,
    submit: async (draft) => {
      if (checking.current || attempt.pending) return;
      const lost = attempt.resume();
      if (lost) {
        send(lost, draft);
        return;
      }
      setError(undefined);
      save.reset();
      const { request, errors: found } = treatmentRequest(draft);
      if (Object.keys(found).length > 0 || !request) {
        // Before locking the form: a disabled field could not receive the focus.
        setErrors(found);
        setRevision((value) => value + 1);
        return;
      }
      checking.current = true;
      setLoading(true);
      try {
        await confirm(draft, request);
      } catch (error_) {
        await reload(
          draft,
          error_ instanceof Error ? error_.message : copyPt.couldNotPrepareTheTreatise,
        );
      } finally {
        checking.current = false;
        setLoading(false);
      }
    },
    clear: (...names) => {
      setErrors((current) => withoutErrors(current, names));
      setError(undefined);
      save.reset();
    },
  };
}

export function useTreatment({
  studentId,
  initialIds,
  onClose,
  onConfirmed,
}: {
  studentId: string | undefined;
  initialIds: string[];
  onClose: () => void;
  onConfirmed: (() => void) | undefined;
}): TreatmentState {
  const [showAll, setShowAll] = useState(initialIds.length === 0);
  const { available, rows } = useTreatmentRows({ studentId, initialIds }, showAll);
  const draft = useTreatmentDraft(initialIds);
  const flow = useTreatmentFlow({ refetch: available.refetch, onClose, onConfirmed });
  const chosen = rows.filter((row) => draft.selected.includes(row.id));
  const charges = chosen.reduce((sum, row) => sum + row.chargesCents, 0);
  const balance = chosen.reduce((sum, row) => sum + row.balanceCents, 0);
  const lateFee = chosen.reduce((sum, row) => sum + row.agreedLateFeeCents, 0);
  const suspensionOnly = chosen.length > 0 && charges + lateFee === 0;
  const suspension = draft.suspend || suspensionOnly;
  const choice = { ...draft, suspension };
  const cuts = chosen.map((row) => ({
    wanted: treatmentReduction(row, choice),
    limit: treatmentLimit(row, choice),
  }));
  const reduction = cuts.reduce((sum, { wanted, limit }) => sum + (wanted > limit ? 0 : wanted), 0);
  const until = parseDateBR(draft.until);
  return {
    ...draft,
    ...flow,
    available,
    rows,
    chosen,
    visible: showAll
      ? rows
      : rows.filter((row) => chosen.includes(row) || initialIds.includes(row.id)),
    showAll,
    charges,
    balance: suspension ? balance : balance + lateFee,
    lateFee: suspension ? 0 : lateFee,
    suspension,
    suspensionOnly,
    reduction,
    // Too much is still an intention: confirming points at the field instead of asking for one.
    acts: suspension || cuts.some(({ wanted }) => wanted > 0),
    validUntil: suspension && until && until > saoPauloDateOnly(new Date()) ? draft.until : null,
    submit: async () => {
      if (flow.uncertain || (!available.isPending && !available.isError))
        await flow.submit({ ...draft, studentId, chosen, suspension });
    },
    ...treatmentActions({ draft, flow, rows }),
    toggleShowAll: () => setShowAll((current) => !current),
  };
}

const MAX_SELECTION = 100;
function treatmentActions({
  draft,
  flow,
  rows,
}: {
  draft: ReturnType<typeof useTreatmentDraft>;
  flow: TreatmentFlow;
  rows: TreatmentRow[];
}): Pick<
  TreatmentState,
  | "toggle"
  | "toggleAll"
  | "changeMode"
  | "changeAmount"
  | "changeSuspension"
  | "changeUntil"
  | "changeReason"
> {
  return {
    toggle: (id, checked) => {
      draft.setSelected((ids) =>
        checked ? [...new Set([...ids, id])] : ids.filter((value) => value !== id),
      );
      flow.clear("selection", "action", "until");
    },
    toggleAll: (checked) => {
      draft.setSelected(checked ? rows.slice(0, MAX_SELECTION).map((row) => row.id) : []);
      flow.clear("selection", "action", "until");
    },
    changeMode: (value) => {
      draft.setMode(value);
      flow.clear("action", ...rows.map((row) => row.id));
    },
    changeAmount: (id, value) => {
      draft.setAmounts((current) => ({ ...current, [id]: value }));
      flow.clear(id, "action");
    },
    changeSuspension: (value) => {
      draft.setSuspend(value);
      flow.clear("action", "until");
    },
    changeUntil: (value) => {
      draft.setUntil(value);
      flow.clear("until");
    },
    changeReason: (value) => {
      draft.setReason(value);
      flow.clear("reason");
    },
  };
}
