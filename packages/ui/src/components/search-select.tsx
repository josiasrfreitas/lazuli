"use client";
import copyPt from "../i18n/pt.json";
import {
  useMemo,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
  type RefObject,
} from "react";
import { Combobox } from "@base-ui/react/combobox";
import { Plus, Search } from "lucide-react";
import { Input, type InputSize } from "./input";
import { SelectedTags } from "./search-select-value";
import { anchoredMotion } from "../lib/anchored-motion";
import { cn } from "../lib/utils";

export type SearchSelectOption = {
  id: string;
  label: string;
  description?: string;
  document?: string;
};
const POPUP_OFFSET = 4;

type SearchItem = SearchSelectOption & { kind: "option" | "create" };
export type SearchSelectProps = {
  size?: InputSize;
  name: string;
  placeholder: string;
  showSearchIcon?: boolean;
  attribution?: ReactElement | undefined;
  value: SearchSelectOption | null;
  query: string;
  options: readonly SearchSelectOption[];
  onQueryChange: (query: string) => void;
  onSelect: (option: SearchSelectOption) => void;
  onClear: () => void;
  onCreate?: (query: string) => void;
  emptyMessage?: string;
  openOnFocus?: boolean;
  /** Keep suggestions hidden until the query has this many non-whitespace characters. */
  minQueryLength?: number;
  /** Only open suggestions after a successful search has returned a choice. */
  resultsOnly?: boolean;
  loading?: boolean;
  failed?: boolean;
  invalid?: boolean;
  disabled?: boolean;
  /** For a field without a label of its own on the screen. */
  label?: string;
  /** The id a label outside points to. */
  id?: string;
  /** What an option shows, when a name and a description do not tell it from the others. */
  renderOption?: (option: SearchSelectOption) => ReactNode;
  /** The options need more room than the field has. */
  wide?: boolean;
};

function SearchResults({
  attribution,
  items,
  loading,
  failed,
  emptyMessage,
  renderOption,
  wide,
}: SearchResultsInput): ReactElement | null {
  const empty = !loading && !failed && items.length === 0;
  if (empty && emptyMessage === "") return null;
  return (
    <Combobox.Portal>
      <Combobox.Positioner
        align={wide ? "start" : "center"}
        sideOffset={POPUP_OFFSET}
        className="z-50"
      >
        <Combobox.Popup
          className={cn(
            wide
              ? "w-[max(var(--anchor-width),min(32rem,calc(100vw-1rem)))]"
              : "w-(--anchor-width)",
            "rounded-md border border-transparent teacher:border-border bg-popover p-1 text-popover-foreground shadow-md",
            anchoredMotion,
          )}
        >
          <SearchResultStatus
            loading={loading}
            failed={failed}
            emptyMessage={empty ? emptyMessage : undefined}
          />
          <SearchResultItems items={items} loading={loading} renderOption={renderOption} />
          {items.length > 0 && attribution}
        </Combobox.Popup>
      </Combobox.Positioner>
    </Combobox.Portal>
  );
}

function SearchResultStatus({
  loading,
  failed,
  emptyMessage,
}: Pick<SearchResultsInput, "loading" | "failed"> & {
  /** Only when nothing was found. */
  emptyMessage: string | undefined;
}): ReactElement {
  return (
    <>
      {loading && (
        <p role="status" className="p-2 text-caption">
          {copyPt.searchingProgress}
        </p>
      )}
      {failed && (
        <p role="alert" className="p-2 text-caption text-destructive">
          {copyPt.searchUnavailableTryAgain}
        </p>
      )}
      {emptyMessage !== undefined && (
        <p role="status" className="p-2 text-caption text-muted-foreground">
          {emptyMessage}
        </p>
      )}
    </>
  );
}

function SearchResultItems({
  items,
  loading,
  renderOption,
}: {
  items: readonly SearchItem[];
  loading: boolean;
  renderOption: SearchSelectProps["renderOption"];
}): ReactElement {
  return (
    <Combobox.List className="scrollbar-subtle max-h-60 overflow-y-auto">
      {items.map((item, index) => (
        <Combobox.Item
          key={`${item.kind}:${item.id}`}
          value={item}
          index={index}
          disabled={loading && item.kind === "option"}
          className="flex cursor-default flex-col rounded-sm px-2 py-2 text-control outline-none select-none data-highlighted:bg-accent data-highlighted:text-accent-foreground data-disabled:opacity-disabled"
        >
          {renderOption && item.kind === "option" ? renderOption(item) : <OptionText item={item} />}
        </Combobox.Item>
      ))}
    </Combobox.List>
  );
}

function OptionText({ item }: { item: SearchItem }): ReactElement {
  return (
    <>
      <span className="flex items-center gap-2">
        {item.kind === "create" && <Plus aria-hidden="true" className="size-4" />}
        {item.label}
      </span>
      {item.description && (
        <span className="text-caption text-muted-foreground">{item.description}</span>
      )}
    </>
  );
}

function searchItems(options: readonly SearchSelectOption[], allowCreate: boolean): SearchItem[] {
  return [
    ...options.map((option) => ({ ...option, kind: "option" as const })),
    ...(allowCreate ? [{ kind: "create" as const, id: "", label: copyPt.registerNew }] : []),
  ];
}

function SearchInput({ props, open, close, highlighted }: SearchInputInput): ReactElement {
  return (
    <div className="relative h-fit">
      {props.showSearchIcon && (
        <Search
          aria-hidden="true"
          className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-icon"
        />
      )}
      <Combobox.Input
        aria-label={props.label}
        id={props.id}
        name={props.name}
        render={
          <Input
            size={props.size ?? "sm"}
            invalid={props.invalid ?? false}
            className={props.showSearchIcon ? "pl-9" : undefined}
          />
        }
        placeholder={props.placeholder}
        onFocus={() => {
          if (props.openOnFocus) open();
        }}
        onChange={(event) => {
          highlighted.current = undefined;
          open();
          props.onQueryChange(event.currentTarget.value);
        }}
        onKeyDown={(event) => {
          if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
          // Let Base UI select the item reached with the arrow keys.
          if (highlighted.current) return;
          event.preventDefault();
          event.preventBaseUIHandler();
          if (!props.loading && props.options[0]) props.onSelect(props.options[0]);
          else if (!props.loading) props.onCreate?.(props.query);
          close();
        }}
      />
    </div>
  );
}

/** Server-filtered results with optional creation. Enter selects a result without submitting. */
export function SearchSelect(props: SearchSelectProps): ReactElement {
  const { value, query, options, loading = false, failed = false } = props;
  const [open, setOpen] = useState(false);
  const highlighted = useRef<SearchItem | undefined>(undefined);
  const allowCreate = props.onCreate !== undefined;
  const items = useMemo(() => searchItems(options, allowCreate), [options, allowCreate]);
  if (value) return <SelectedSearchValue {...props} value={value} />;
  return (
    <Combobox.Root<SearchItem>
      autoHighlight
      open={searchIsOpen(open, props)}
      onOpenChange={(next) => {
        highlighted.current = undefined;
        setOpen(next);
      }}
      onItemHighlighted={(item) => {
        highlighted.current = item;
      }}
      autoComplete="off"
      disabled={props.disabled}
      filter={null}
      items={items}
      value={null}
      inputValue={query}
      itemToStringLabel={(item) => item.label}
      isItemEqualToValue={(item, selected) =>
        item.kind === selected.kind && item.id === selected.id
      }
      onValueChange={(item) => selectSearchItem(item, props)}
    >
      <SearchInput
        props={props}
        open={() => setOpen(true)}
        close={() => setOpen(false)}
        highlighted={highlighted}
      />
      <SearchResults
        attribution={props.attribution}
        items={items}
        loading={loading}
        failed={failed}
        emptyMessage={props.emptyMessage ?? "Nenhum resultado encontrado."}
        renderOption={props.renderOption}
        wide={props.wide ?? false}
      />
    </Combobox.Root>
  );
}

export function searchIsOpen(
  open: boolean,
  props: Pick<
    SearchSelectProps,
    "query" | "minQueryLength" | "resultsOnly" | "loading" | "failed" | "options" | "onCreate"
  >,
): boolean {
  return (
    open &&
    props.query.trim().length >= (props.minQueryLength ?? 0) &&
    (!props.resultsOnly ||
      (!props.loading && !props.failed && (props.options.length > 0 || Boolean(props.onCreate))))
  );
}

function selectSearchItem(item: SearchItem | null, props: SearchSelectProps): void {
  if (!item) return;
  if (item.kind === "create") props.onCreate?.(props.query);
  else if (!props.loading) props.onSelect(item);
}

function SelectedSearchValue(
  props: SearchSelectProps & { value: SearchSelectOption },
): ReactElement {
  return (
    <SelectedTags
      touchSized={props.size === "compact-responsive"}
      value={props.value}
      onClear={props.onClear}
      disabled={props.disabled}
    />
  );
}

type SearchResultsInput = {
  attribution?: ReactElement | undefined;
  items: readonly SearchItem[];
  loading: boolean;
  failed: boolean;
  emptyMessage: string;
  renderOption: SearchSelectProps["renderOption"];
  wide: boolean;
};
type SearchInputInput = {
  props: SearchSelectProps;
  open: () => void;
  close: () => void;
  highlighted: RefObject<SearchItem | undefined>;
};
