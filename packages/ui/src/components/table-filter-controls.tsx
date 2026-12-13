"use client";
import copyPt from "../i18n/pt.json";
import { useState, type ReactElement } from "react";
import {
  CalendarDays,
  Check,
  CircleDollarSign,
  ListFilter,
  SlidersHorizontal,
  ToggleRight,
  X,
} from "lucide-react";
import { Button } from "./button";
import { Checkbox } from "./checkbox";
import { CurrencyInput } from "./currency-input";
import { Input } from "./input";
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "./popover";
import { Switch } from "./switch";
import { SearchSelect } from "./search-select";
import { SegmentedControl, SegmentedControlItem } from "./segmented-control";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "./select";
import {
  allMatchLabel,
  summary,
  type TableFilterField,
  type TableFilterOption,
} from "./table-filter-model";

const VISIBLE_LIMIT = 20;
const CENTS_PER_REAL = 100;
type RemoteField = Extract<TableFilterField, { kind: "remote-options" }>;
type RangeField = Extract<TableFilterField, { kind: "period" | "amount" }>;

function RemoteOptionRow({
  option,
  field,
}: {
  option: TableFilterOption;
  field: RemoteField;
}): ReactElement {
  const selected = field.selected.includes(option.id);
  return (
    <li>
      <Button
        variant="ghost"
        size="sm"
        className="h-auto min-h-control-sm w-full whitespace-normal px-2 py-1 text-left font-normal [&>span]:w-full [&>span]:justify-between"
        aria-pressed={selected}
        onClick={() =>
          field.onChange(
            selected
              ? field.selected.filter((id) => id !== option.id)
              : [...field.selected, option.id],
          )
        }
      >
        <span className="min-w-0 flex-1 break-words">{option.label}</span>
        {selected ? <Check aria-hidden="true" className="size-4" /> : null}
      </Button>
    </li>
  );
}

function RemoteOptionsResults({
  field,
  query,
}: {
  field: RemoteField;
  query: string;
}): ReactElement {
  const result = field.result.query === query ? field.result : null;
  if (query === "" && result?.status === "idle")
    return <p className="px-2 py-2 text-muted-foreground">{copyPt.enterToFindOptions}</p>;
  if (!result || result.status === "loading" || result.status === "idle") {
    return (
      <p className="px-2 py-2 text-muted-foreground" role="status">
        {copyPt.searching} {field.label.toLocaleLowerCase("pt-BR")}...
      </p>
    );
  }
  if (result.status === "error") {
    return (
      <div className="flex items-center justify-between gap-2 px-2 py-2">
        <p role="alert">
          {copyPt.searchFailed} {field.label.toLocaleLowerCase("pt-BR")}.
        </p>
        <Button variant="ghost" size="sm" onClick={result.onRetry}>
          {copyPt.tryAgain2}
        </Button>
      </div>
    );
  }
  const options = result.options.slice(0, VISIBLE_LIMIT);
  if (options.length === 0)
    return <p className="px-2 py-2 text-muted-foreground">{copyPt.noOptionFound}</p>;
  return (
    <ul>
      {options.map((option) => (
        <RemoteOptionRow key={option.id} option={option} field={field} />
      ))}
    </ul>
  );
}

function RemoteOptionsEditor({ field }: { field: RemoteField }): ReactElement {
  const query = field.search.trim();
  const result = field.result.query === query ? field.result : null;
  const hasMore =
    result?.status === "ready" && (result.hasMore || result.options.length > VISIBLE_LIMIT);
  return (
    <div className="space-y-2">
      <Input
        aria-label={`Buscar ${field.label}`}
        size="sm"
        type="search"
        maxLength={field.searchMaxLength}
        value={field.search}
        onChange={(event) => field.onSearchChange(event.target.value)}
        placeholder={`Buscar ${field.label.toLocaleLowerCase("pt-BR")}`}
      />
      <div className="scrollbar-subtle max-h-52 overflow-y-auto pr-2">
        <RemoteOptionsResults field={field} query={query} />
      </div>
      {hasMore ? (
        <p className="px-2 text-micro text-muted-foreground">
          {copyPt.showingOffFirst20RefinishSearchFindOthers}
        </p>
      ) : null}
    </div>
  );
}

type OptionsField = Extract<TableFilterField, { kind: "options" }>;

/** "Qualquer uma / Ambas" ("Todas" from three on), shown only while two or more options are selected. */
function MatchControl({ field }: { field: OptionsField }): ReactElement | null {
  const { match } = field;
  if (!match || field.selected.length < 2) return null;
  return (
    <div className="flex flex-col items-start gap-1">
      <span className="text-caption text-muted-foreground">{copyPt.combine}</span>
      <SegmentedControl
        aria-label={`Combinar ${field.label.toLocaleLowerCase("pt-BR")}`}
        size="sm"
        value={match.value}
        onValueChange={(value) => {
          if (value === "any" || value === "all") match.onChange(value);
        }}
      >
        <SegmentedControlItem value="any">{copyPt.anyOneOfThem}</SegmentedControlItem>
        <SegmentedControlItem value="all">
          {allMatchLabel(field.selected.length)}
        </SegmentedControlItem>
      </SegmentedControl>
    </div>
  );
}

function OptionsEditor({
  field,
}: {
  field: Extract<TableFilterField, { kind: "options" }>;
}): ReactElement {
  const [search, setSearch] = useState("");
  if (field.searchOptions)
    return (
      <SearchSelect
        name={field.id}
        placeholder={`Buscar ${field.label.toLocaleLowerCase("pt-BR")}`}
        showSearchIcon
        openOnFocus
        query={search}
        onQueryChange={setSearch}
        options={field.searchOptions(search)}
        value={field.options.find((option) => field.selected.includes(option.id)) ?? null}
        onSelect={(option) => {
          field.onChange([option.id]);
          setSearch("");
        }}
        onClear={() => {
          field.onClear();
          setSearch("");
        }}
      />
    );
  if (field.selectionMode === "single") return <SingleOptionDropdown field={field} />;
  if (field.presentation === "dropdown") return <OptionsDropdown field={field} />;
  return (
    <div className="space-y-2">
      {field.onSearch ? (
        <Input
          aria-label={`Buscar ${field.label}`}
          size="sm"
          type="search"
          value={search}
          onChange={(event) => {
            setSearch(event.target.value);
            field.onSearch?.(event.target.value);
          }}
          placeholder={copyPt.searchOption}
        />
      ) : null}
      <MatchControl field={field} />
      <div className="scrollbar-subtle grid max-h-52 grid-cols-[repeat(auto-fit,minmax(min(100%,8rem),1fr))] gap-1 overflow-y-auto pr-2">
        {field.options.map((option) => (
          <label
            key={option.id}
            className="flex min-w-0 cursor-pointer items-start gap-2 rounded-sm p-1.5 hover:bg-accent"
          >
            <Checkbox
              className="mt-0.5"
              checked={field.selected.includes(option.id)}
              onCheckedChange={(checked) =>
                field.onChange(
                  checked
                    ? [...field.selected, option.id]
                    : field.selected.filter((id) => id !== option.id),
                )
              }
            />
            <span className="min-w-0 break-words">{option.label}</span>
          </label>
        ))}
        {field.options.length === 0 ? (
          <p className="text-muted-foreground">{copyPt.noOptionFound}</p>
        ) : null}
      </div>
    </div>
  );
}

function SingleOptionDropdown({
  field,
}: {
  field: Extract<TableFilterField, { kind: "options" }>;
}): ReactElement {
  const items = field.options.map((option) => ({ value: option.id, label: option.label }));
  return (
    <Select
      items={items}
      value={field.selected[0] ?? null}
      onValueChange={(value) => field.onChange(value === null ? [] : [value])}
    >
      <SelectTrigger size="sm" aria-label={field.label} disabled={items.length === 0}>
        <SelectValue placeholder={copyPt.select} />
      </SelectTrigger>
      <SelectContent>
        {items.map((item) => (
          <SelectItem key={item.value} value={item.value}>
            {item.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

function OptionsDropdown({
  field,
}: {
  field: Extract<TableFilterField, { kind: "options" }>;
}): ReactElement {
  const items = field.options.map((option) => ({ value: option.id, label: option.label }));
  return (
    <Select multiple items={items} value={field.selected} onValueChange={field.onChange}>
      <SelectTrigger size="sm" aria-label={field.label} disabled={items.length === 0}>
        <SelectValue placeholder={copyPt.select} />
      </SelectTrigger>
      <SelectContent>
        {items.map((item) => (
          <SelectItem key={item.value} value={item.value}>
            {item.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

function amountToCents(value: string): number | null {
  const match = /^(0|[1-9]\d*)(?:\.(\d{1,2}))?$/u.exec(value);
  if (!match) return null;
  const cents = Number(match[1]) * CENTS_PER_REAL + Number((match[2] ?? "").padEnd(2, "0"));
  return Number.isSafeInteger(cents) ? cents : null;
}

function centsToAmount(cents: number | null): string {
  if (cents === null) return "";
  return `${Math.floor(cents / CENTS_PER_REAL)}.${String(cents % CENTS_PER_REAL).padStart(2, "0")}`;
}

function RangeEditor({ field }: { field: RangeField }): ReactElement {
  const period = field.kind === "period";
  return (
    <div className="grid grid-cols-1 gap-2 min-[320px]:grid-cols-2">
      <label className="space-y-1">
        {period ? copyPt.fromLabel : copyPt.minimum}
        {period ? (
          <Input
            aria-label={`${field.label}: início`}
            size="sm"
            type="date"
            max={field.to || undefined}
            value={field.from}
            onChange={(event) => field.onChange(event.target.value, field.to)}
          />
        ) : (
          <CurrencyInput
            aria-label={`${field.label}: início`}
            size="sm"
            value={amountToCents(field.from)}
            onValueChange={(cents) => field.onChange(centsToAmount(cents), field.to)}
          />
        )}
      </label>
      <label className="space-y-1">
        {period ? copyPt.until : copyPt.maximum}
        {period ? (
          <Input
            aria-label={`${field.label}: fim`}
            size="sm"
            type="date"
            min={field.from || undefined}
            value={field.to}
            onChange={(event) => field.onChange(field.from, event.target.value)}
          />
        ) : (
          <CurrencyInput
            aria-label={`${field.label}: fim`}
            size="sm"
            value={amountToCents(field.to)}
            onValueChange={(cents) => field.onChange(field.from, centsToAmount(cents))}
          />
        )}
      </label>
    </div>
  );
}

function FieldEditor({ field }: { field: TableFilterField }): ReactElement {
  if (field.kind === "options") return <OptionsEditor field={field} />;
  if (field.kind === "remote-options") return <RemoteOptionsEditor field={field} />;
  if (field.kind === "toggle") {
    return (
      <label className="flex cursor-pointer items-center justify-between gap-3 rounded-sm py-1.5">
        <span>{field.label}</span>
        <Switch checked={field.checked} onCheckedChange={field.onChange} />
      </label>
    );
  }
  return <RangeEditor field={field} />;
}

export function FilterIcon({ field }: { field: TableFilterField }): ReactElement {
  const Icon =
    field.icon ??
    {
      options: ListFilter,
      "remote-options": ListFilter,
      period: CalendarDays,
      amount: CircleDollarSign,
      toggle: ToggleRight,
    }[field.kind];
  return <Icon aria-hidden="true" className="size-4 shrink-0" />;
}

function ClearFieldButton({ field }: { field: TableFilterField }): ReactElement {
  return (
    <Button
      variant="ghost"
      size="icon-sm"
      aria-label={`Limpar ${field.label}`}
      onClick={field.onClear}
    >
      <X aria-hidden="true" />
    </Button>
  );
}

export function InlineField({ field }: { field: TableFilterField }): ReactElement {
  if (field.kind === "toggle") {
    return (
      <label className="flex cursor-pointer items-center gap-2 rounded-md border border-border px-3 py-1.5">
        <FilterIcon field={field} />
        <span>{field.label}</span>
        <Switch checked={field.checked} onCheckedChange={field.onChange} />
      </label>
    );
  }
  const active = summary(field);
  return (
    <Popover>
      <PopoverTrigger
        render={
          <Button
            variant="secondary"
            size="sm"
            aria-label={`${field.label}${active ? `: ${active}` : ""}`}
            data-filter-active={active ? "" : undefined}
          />
        }
      >
        <FilterIcon field={field} />
        {field.label}
        {active
          ? ` · ${field.kind === "options" || field.kind === "remote-options" ? field.selected.length : "1"}`
          : ""}
      </PopoverTrigger>
      <PopoverContent
        className="max-w-[calc(100vw-2rem)]"
        size={field.kind === "options" ? "sm" : "md"}
        align="start"
      >
        <div className="mb-3 flex items-center justify-between gap-2">
          <PopoverTitle>{field.label}</PopoverTitle>
          {active ? <ClearFieldButton field={field} /> : null}
        </div>
        <FieldEditor field={field} />
      </PopoverContent>
    </Popover>
  );
}

function SecondaryFieldSection({ field }: { field: TableFilterField }): ReactElement {
  return (
    <section className="space-y-2 border-b border-border pb-3 last:border-0">
      {field.kind === "toggle" ? (
        <label className="flex cursor-pointer items-center justify-between gap-3 py-1.5">
          <span className="flex items-center gap-2 font-semibold">
            <FilterIcon field={field} />
            {field.label}
          </span>
          <Switch checked={field.checked} onCheckedChange={field.onChange} />
        </label>
      ) : (
        <>
          <div className="flex items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 font-semibold">
              <FilterIcon field={field} />
              {field.label}
            </h2>
            {summary(field) ? <ClearFieldButton field={field} /> : null}
          </div>
          <FieldEditor field={field} />
        </>
      )}
    </section>
  );
}

export function MoreFilters({
  fields,
  activeCount,
}: {
  fields: TableFilterField[];
  activeCount: number;
}): ReactElement {
  return (
    <Popover>
      <PopoverTrigger
        render={
          <Button
            variant="secondary"
            size="sm"
            className="max-w-full px-1.5"
            aria-label={`Mais filtros${activeCount > 0 ? `, ${activeCount} ativos` : ""}`}
            data-filter-active={activeCount > 0 ? "" : undefined}
          />
        }
      >
        <SlidersHorizontal aria-hidden="true" className="size-4" /> {copyPt.moreFilters}
        {activeCount > 0 ? (
          <span className="hidden min-[320px]:inline">· {activeCount}</span>
        ) : null}
      </PopoverTrigger>
      <PopoverContent
        aria-label={copyPt.moreFilters}
        className="w-[min(24rem,calc(100vw-2rem))] p-2"
        align="end"
      >
        <div className="scrollbar-subtle max-h-[min(70vh,calc(var(--available-height)-2.5rem))] space-y-4 overflow-y-auto p-2 pr-3">
          {fields.map((field) => (
            <SecondaryFieldSection key={field.id} field={field} />
          ))}
        </div>
      </PopoverContent>
    </Popover>
  );
}
