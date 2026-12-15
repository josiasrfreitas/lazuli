"use client";

import { normalizeSearch } from "@lazuli/domain";
import { Input, Popover, PopoverContent, PopoverTrigger } from "@lazuli/ui";
import { Check, Search } from "lucide-react";
import { useId, useRef, useState, type ReactElement } from "react";

import { formatBRLFromCents as money } from "~/lib/format";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import { bookPrice, type BookPrices, type BookStage } from "./book-rows-model";
import styles from "./book-picker.module.css";
type Option = { stage: BookStage; taken: boolean };

/** The book of the chosen stage leads and the ones already in the contract close the list. */
function optionsFor(
  stages: readonly BookStage[],
  {
    query,
    taken,
    suggested,
  }: { query: string; taken: readonly string[]; suggested: string | null },
): Option[] {
  const term = normalizeSearch(query);
  const rank = ({ id }: BookStage): number => (taken.includes(id) ? 2 : Number(id !== suggested));
  return stages
    .filter((stage) =>
      normalizeSearch(`${stage.name} ${stage.internalCode} ${stage.track.name}`).includes(term),
    )
    .toSorted((left, right) => rank(left) - rank(right))
    .map((stage) => ({ stage, taken: taken.includes(stage.id) }));
}

function Choices({
  options,
  prices,
  active,
  id,
  selected,
  suggested,
  onActive,
  onPick,
}: {
  options: Option[];
  prices: BookPrices;
  active: number;
  id: string;
  selected: string | null;
  suggested: string | null;
  onActive: (index: number) => void;
  onPick: (option: Option) => void;
}): ReactElement {
  return (
    <ul
      aria-label={copyPt.books}
      className={`${styles.options} scrollbar-subtle`}
      id={id}
      role="listbox"
    >
      {options.map((option, index) => {
        const { stage, taken } = option;
        const chosen = stage.id === selected;
        return (
          <li
            aria-disabled={(taken && !chosen) || undefined}
            aria-selected={chosen}
            data-active={index === active || undefined}
            id={`${id}-${index}`}
            key={stage.id}
            onClick={() => onPick(option)}
            onMouseMove={() => onActive(index)}
            ref={(item) => {
              if (index === active) item?.scrollIntoView({ block: "nearest" });
            }}
            role="option"
          >
            <span className={styles.name}>
              <strong>{stage.name}</strong>
              <small>
                {taken && !chosen ? copyPt.alreadyInTheContract : null}
                {stage.id === suggested && !taken ? copyPt.bookOfTheChosenStage : null}
                {chosen || (stage.id !== suggested && !taken) ? stage.track.name : null}
              </small>
            </span>
            <span className={styles.price}>{money(bookPrice(stage, prices))}</span>
            <Check aria-hidden="true" className="size-4" data-shown={chosen || undefined} />
          </li>
        );
      })}
    </ul>
  );
}

/** Choosing a book: search by name, code or track, with the price of each one in sight. */
export function BookPicker({
  stages,
  prices,
  trigger,
  label,
  selected = null,
  taken,
  suggested,
  onPick,
}: {
  stages: readonly BookStage[];
  prices: BookPrices;
  trigger: ReactElement;
  label: string;
  selected?: string | null;
  taken: readonly string[];
  suggested: string | null;
  onPick: (stageId: string) => void;
}): ReactElement {
  const id = useId();
  const search = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const options = optionsFor(stages, { query, taken, suggested });
  const pick = ({ stage, taken: used }: Option): void => {
    if (used && stage.id !== selected) return;
    setOpen(false);
    if (stage.id !== selected) onPick(stage.id);
  };
  const move = (step: number): void =>
    setActive((current) => (current + step + options.length) % Math.max(1, options.length));
  return (
    <Popover
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) return;
        setQuery("");
        const first = optionsFor(stages, { query: "", taken, suggested });
        setActive(
          Math.max(
            0,
            first.findIndex((option) => (selected ? option.stage.id === selected : !option.taken)),
          ),
        );
      }}
      open={open}
    >
      <PopoverTrigger aria-label={label} render={trigger} />
      <PopoverContent
        align="start"
        className={styles.panel}
        initialFocus={search}
        showArrow={false}
        size="lg"
      >
        <div className={styles.search}>
          <Search aria-hidden="true" className="size-4" />
          <Input
            aria-activedescendant={options[active] ? `${id}-${active}` : undefined}
            aria-controls={id}
            aria-expanded
            aria-label={copyPt.searchBooks}
            autoComplete="off"
            name="book-search"
            onChange={(event) => {
              setQuery(event.target.value);
              setActive(0);
            }}
            onKeyDown={(event) => {
              if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                event.preventDefault();
                move(event.key === "ArrowDown" ? 1 : -1);
              }
              if (event.key !== "Enter") return;
              event.preventDefault();
              const option = options[active];
              if (option) pick(option);
            }}
            placeholder={copyPt.nameCodeOrTrack}
            ref={search}
            role="combobox"
            value={query}
          />
        </div>
        {options.length > 0 ? (
          <Choices
            active={active}
            id={id}
            onActive={setActive}
            onPick={pick}
            options={options}
            prices={prices}
            selected={selected}
            suggested={suggested}
          />
        ) : (
          <p className={styles.empty} role="status">
            {formatMessage(copyPt.formatNoBookMatches, query.trim())}
          </p>
        )}
      </PopoverContent>
    </Popover>
  );
}
