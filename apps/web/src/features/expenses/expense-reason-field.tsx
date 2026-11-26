"use client";
import { useDeferredValue, useRef, useState, type ReactElement } from "react";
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
  label: "Outro",
  description: "Descrever só nesta despesa",
};

function option(reason: Reason): SearchSelectOption {
  return { id: reason.id, label: reason.name };
}

export function ExpenseReasonField({
  createReason,
  pending,
}: {
  createReason: CreateReason;
  pending: boolean;
}): ReactElement {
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
  const options = (matching.data ?? []).map(option);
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
        if (result.kind === "duplicate") setNotice("Este motivo já existe e foi selecionado.");
      }
    } catch {
      setNotice("Não foi possível cadastrar o motivo. Tente novamente.");
    }
  }
  return (
    <div ref={field} className="grid min-w-0 gap-2">
      <Field name="reasonSearch">
        <Label>Motivo</Label>
        <SearchSelect
          name="reasonSearch"
          placeholder="Busque um motivo ou escolha Outro"
          size="compact-responsive"
          openOnFocus
          value={selected}
          query={query}
          options={loading ? [] : options}
          loading={loading}
          failed={matching.isError}
          disabled={pending}
          onQueryChange={(value) => {
            setQuery(value.slice(0, MAX_EXPENSE_REASON_LENGTH));
            setSuggestions([]);
            setNotice("");
          }}
          onSelect={select}
          onClear={() => {
            setSelected(null);
            setNotice("");
            focusControl('[role="combobox"]');
          }}
          {...(query.trim() && !loading && !matching.isError
            ? { onCreate: () => void create() }
            : {})}
        />
      </Field>
      {notice && (
        <p role="status" className="text-caption">
          {notice}
        </p>
      )}
      {suggestions.length > 0 && (
        <div className="grid min-w-0 gap-2 rounded-md border border-border p-3">
          <p role="status" className="text-caption">
            Já existe um motivo parecido com “{query.trim()}”.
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
                <span className="truncate">Usar {reason.name}</span>
              </Button>
            ))}
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={pending}
              onClick={() => void create(true)}
            >
              Confirmar novo motivo
            </Button>
          </div>
        </div>
      )}
      {selected &&
        (selected.id === OTHER.id ? (
          <Field>
            <Label htmlFor="expense-reason">Descrição desta despesa</Label>
            <Input
              id="expense-reason"
              name="reason"
              autoComplete="off"
              maxLength={MAX_EXPENSE_REASON_LENGTH}
              placeholder="Descreva o motivo"
            />
          </Field>
        ) : (
          <input type="hidden" name="reasonId" value={selected.id} />
        ))}
    </div>
  );
}
