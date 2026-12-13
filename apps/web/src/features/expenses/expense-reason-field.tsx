"use client";
import copyPt from "../../i18n/pt";
import { useDeferredValue, useRef, useState, type ReactElement, type RefObject } from "react";
import type { RouterOutputs } from "@lazuli/api";
import { Button, Field, Input, Label, SearchSelect, type SearchSelectOption } from "@lazuli/ui";
import { MAX_EXPENSE_REASON_LENGTH, type CreateExpenseReasonInput } from "@lazuli/validators";
import { trpc } from "~/lib/trpc";

export type CreateReason = (
  input: CreateExpenseReasonInput,
) => Promise<RouterOutputs["finance"]["createExpenseReason"]>;
type Reason = { id: string; name: string };
const OTHER: SearchSelectOption = {
  id: "other",
  label: copyPt.other,
  description: copyPt.describeOnlyInThisExpense,
};

function option(reason: Reason): SearchSelectOption {
  return { id: reason.id, label: reason.name };
}

type ReasonSearch = {
  field: RefObject<HTMLDivElement | null>;
  query: string;
  selected: SearchSelectOption | null;
  suggestions: Reason[];
  notice: string;
  options: SearchSelectOption[];
  loading: boolean;
  failed: boolean;
  canCreate: boolean;
  select: (option: SearchSelectOption) => void;
  changeQuery: (value: string) => void;
  clear: () => void;
  create: (confirmSimilar?: boolean) => Promise<void>;
};

function useExpenseReasonSearch(createReason: CreateReason): ReasonSearch {
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<SearchSelectOption | null>(null);
  const [suggestions, setSuggestions] = useState<Reason[]>([]);
  const [notice, setNotice] = useState("");
  const field = useRef<HTMLDivElement>(null);
  const deferred = useDeferredValue(query.trim());
  const matching = trpc.finance.expenseReasons.useQuery(
    { query: deferred },
    { enabled: !selected },
  );
  const loading = matching.isFetching || deferred !== query.trim();
  const options = (matching.data ?? []).map((reason) => option(reason));
  if (OTHER.label.toLowerCase().startsWith(query.trim().toLowerCase())) options.push(OTHER);

  function focusControl(selector: string): void {
    requestAnimationFrame(() => field.current?.querySelector<HTMLElement>(selector)?.focus());
  }
  function select(value: SearchSelectOption): void {
    setSelected(value);
    setQuery("");
    setSuggestions([]);
    setNotice("");
    focusControl(value.id === OTHER.id ? '[name="reason"]' : "button");
  }
  async function create(confirmSimilar = false): Promise<void> {
    setNotice("");
    try {
      const result = await createReason({ name: query.trim(), confirmSimilar });
      if (result.kind === "similar") {
        setSuggestions(result.reasons);
        focusControl("[data-suggestion]");
      } else {
        select(option(result.reason));
        if (result.kind === "duplicate")
          setNotice(copyPt.thisReasonAlreadyExistsAndHasBeenSelected);
      }
    } catch {
      setNotice(copyPt.couldNotRegisterMotiveTryAgain);
    }
  }
  return {
    field,
    query,
    selected,
    suggestions,
    notice,
    options,
    loading,
    failed: matching.isError,
    canCreate: Boolean(query.trim()) && !loading && !matching.isError,
    select,
    create,
    changeQuery: (value) => {
      setQuery(value.slice(0, MAX_EXPENSE_REASON_LENGTH));
      setSuggestions([]);
      setNotice("");
    },
    clear: () => {
      setSelected(null);
      setNotice("");
      focusControl('[role="combobox"]');
    },
  };
}

export function ExpenseReasonField({
  createReason,
  pending,
}: {
  createReason: CreateReason;
  pending: boolean;
}): ReactElement {
  const {
    field,
    query,
    selected,
    suggestions,
    notice,
    options,
    loading,
    failed,
    canCreate,
    select,
    changeQuery,
    clear,
    create,
  } = useExpenseReasonSearch(createReason);
  return (
    <div ref={field} className="grid min-w-0 gap-2">
      <Field name="reasonSearch">
        <Label>{copyPt.reason}</Label>
        <SearchSelect
          name="reasonSearch"
          placeholder={copyPt.findAReasonOrChooseAnother}
          size="compact-responsive"
          openOnFocus
          value={selected}
          query={query}
          options={loading ? [] : options}
          loading={loading}
          failed={failed}
          disabled={pending}
          onQueryChange={changeQuery}
          onSelect={select}
          onClear={clear}
          {...(canCreate ? { onCreate: () => void create() } : {})}
        />
      </Field>
      {notice && (
        <p role="status" className="text-caption">
          {notice}
        </p>
      )}
      {suggestions.length > 0 && (
        <ReasonSuggestions
          query={query.trim()}
          suggestions={suggestions}
          pending={pending}
          select={select}
          confirm={() => void create(true)}
        />
      )}
      {selected && <SelectedReason selected={selected} />}
    </div>
  );
}

function ReasonSuggestions({
  query,
  suggestions,
  pending,
  select,
  confirm,
}: Pick<ReasonSearch, "query" | "suggestions" | "select"> & {
  pending: boolean;
  confirm: () => void;
}): ReactElement {
  return (
    <div className="grid min-w-0 gap-2 rounded-md border border-border p-3">
      <p role="status" className="text-caption">
        {copyPt.thereIsAlreadyAReasonSimilarTo}
        {query}”.
      </p>
      <div className="flex flex-wrap gap-2">
        {suggestions.map((reason) => (
          <Button
            key={reason.id}
            className="max-w-full"
            data-suggestion
            type="button"
            variant="secondary"
            size="sm"
            disabled={pending}
            onClick={() => select(option(reason))}
          >
            <span className="truncate">
              {copyPt.use} {reason.name}
            </span>
          </Button>
        ))}
        <Button type="button" variant="ghost" size="sm" disabled={pending} onClick={confirm}>
          {copyPt.confirmNewMotive}
        </Button>
      </div>
    </div>
  );
}

function SelectedReason({ selected }: { selected: SearchSelectOption }): ReactElement {
  if (selected.id !== OTHER.id) return <input type="hidden" name="reasonId" value={selected.id} />;
  return (
    <Field>
      <Label htmlFor="expense-reason">{copyPt.descriptionOfThisExpense}</Label>
      <Input
        id="expense-reason"
        name="reason"
        autoComplete="off"
        maxLength={MAX_EXPENSE_REASON_LENGTH}
        placeholder={copyPt.describeTheReason}
      />
    </Field>
  );
}
