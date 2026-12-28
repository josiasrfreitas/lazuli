"use client";

import type { RouterOutputs } from "@lazuli/api";

import { Button } from "@lazuli/ui/components/button";
import { Field, FieldDescription } from "@lazuli/ui/components/field";
import { Label } from "@lazuli/ui/components/label";
import { SearchSelect } from "@lazuli/ui/components/search-select";
import { X } from "lucide-react";
import { useId, useState, type ReactElement } from "react";

import { trpc } from "~/lib/trpc";

import copyPt from "../../i18n/pt";
import motion from "./motion.module.css";
import { LapisChangeStatus, PersonLapis, type LapisChange } from "./person-lapis";
import { sheetCopy } from "./sheet-copy";

type Person = RouterOutputs["chat"]["people"][number];

const MAX_RESULTS = 8;

function searchable(text: string): string {
  return text
    .normalize("NFD")
    .replaceAll(/\p{Diacritic}/gu, "")
    .toLocaleLowerCase("pt-BR")
    .trim();
}

function roleLabel(role: Person["role"]): string {
  return new Map<string, string>(Object.entries(sheetCopy.roles)).get(role) ?? role;
}

/** People whose name has every word typed, in any order and without accents. */
export function matchPeople(people: readonly Person[], query: string): Person[] {
  const words = searchable(query).split(/\s+/u);
  return people
    .filter((person) => words.every((word) => searchable(person.name).includes(word)))
    .slice(0, MAX_RESULTS);
}

/** Who may use the chat besides the SYSTEM_ADMIN: found by name and kept by id. */
export function PeopleAccess({
  chosen,
  saved,
  onChange,
}: {
  chosen: readonly string[];
  saved: readonly string[];
  onChange: (ids: string[]) => void;
}): ReactElement {
  const people = trpc.chat.people.useQuery();
  const [query, setQuery] = useState("");
  const known = people.data ?? [];
  const available = known.filter((person) => !chosen.includes(person.id));
  const changed = chosen.length !== saved.length || chosen.some((id) => !saved.includes(id));
  return (
    <Field>
      <Label>{sheetCopy.allowedPeople}</Label>
      <SearchSelect
        emptyMessage={sheetCopy.nobodyFound}
        failed={people.isError}
        loading={people.isPending}
        name="chat-person"
        onClear={() => setQuery("")}
        onQueryChange={setQuery}
        onSelect={(person) => {
          onChange([...chosen, person.id]);
          setQuery("");
        }}
        openOnFocus
        options={matchPeople(available, query).map((person) => ({
          id: person.id,
          label: person.name,
          description: roleLabel(person.role),
        }))}
        placeholder={sheetCopy.findPerson}
        query={query}
        showSearchIcon
        value={null}
      />
      <FieldDescription>{sheetCopy.allowedPeopleHint}</FieldDescription>
      {people.isError ? (
        <p className="text-caption text-destructive">{sheetCopy.peopleFailed}</p>
      ) : null}
      {people.isPending ? null : (
        <ChosenPeople
          chosen={chosen}
          known={known}
          saved={saved}
          onRemove={(removed) => onChange(chosen.filter((id) => id !== removed))}
        />
      )}
      <p aria-live="polite" className="text-caption text-muted-foreground">
        {changed ? <span className={motion.status}>{sheetCopy.unsaved}</span> : null}
      </p>
    </Field>
  );
}

function ChosenPeople({
  chosen,
  known,
  saved,
  onRemove,
}: {
  chosen: readonly string[];
  known: readonly Person[];
  saved: readonly string[];
  onRemove: (id: string) => void;
}): ReactElement {
  const hintId = useId();
  const [change, setChange] = useState<LapisChange | null>(null);
  if (chosen.length === 0)
    return <p className="text-caption text-muted-foreground">{sheetCopy.nobodyAllowed}</p>;
  return (
    <>
      <FieldDescription id={hintId}>{copyPt.lapisPersonHint}</FieldDescription>
      <ul className="grid gap-1">
        {chosen.map((id) => {
          const person = known.find((candidate) => candidate.id === id);
          const name = person?.name ?? sheetCopy.unknownPerson;
          return (
            <li
              className={`flex items-center gap-2 rounded-md bg-muted py-1 pr-1 pl-3 ${motion.enter}`}
              key={id}
            >
              <span className="min-w-0 flex-1 truncate text-control">{name}</span>
              {person ? (
                <>
                  <span className="text-caption text-muted-foreground">
                    {roleLabel(person.role)}
                  </span>
                  <PersonLapis
                    allowed={saved.includes(id)}
                    describedBy={hintId}
                    onChange={setChange}
                    person={person}
                  />
                </>
              ) : null}
              <Button
                aria-label={`${sheetCopy.removePerson} ${name}`}
                onClick={() => onRemove(id)}
                size="icon-sm"
                type="button"
                variant="ghost"
              >
                <X aria-hidden="true" />
              </Button>
            </li>
          );
        })}
      </ul>
      <LapisChangeStatus change={change} />
    </>
  );
}
