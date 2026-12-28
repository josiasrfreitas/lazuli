"use client";

import { useDeferredValue, useMemo, useState, type ReactElement } from "react";

import { keepPreviousData } from "@tanstack/react-query";
import { useRouter } from "next/navigation";

import { SearchSelect } from "@lazuli/ui";

import copyPt from "../../i18n/pt";
import { trpc } from "~/lib/trpc";
import type { Central } from "./data";
import { IncludeInSemester } from "./include-student";
import { useMemory } from "./memory";
import { findPeople, MIN_LETTERS, type Found } from "./search";

type People = {
  options: Found[];
  loading: boolean;
  failed: boolean;
};

/** Who is on the board answers at once; the rest of the school joins when the server answers. */
function usePeople({ board, place, semesterId }: Central, query: string): People {
  const text = useDeferredValue(query.trim());
  const enabled = semesterId !== "" && text.length >= MIN_LETTERS;
  const students = trpc.semesterOrganization.students.useQuery(
    { semesterId, search: text, page: 1, unassigned: true },
    { enabled, placeholderData: keepPreviousData },
  );
  const stale = text !== query.trim() || students.isPlaceholderData;
  const rows = enabled ? students.data?.rows : undefined;
  const options = useMemo(
    () => findPeople(board, { query, place, students: rows ?? [], stale }),
    [board, place, query, rows, stale],
  );
  const failed = students.isError && !stale;
  const waiting = board === undefined || stale || students.isPending;
  return { options, failed, loading: !failed && waiting && options.length === 0 };
}

export function PersonSearch({ central }: { central: Central }): ReactElement {
  const router = useRouter();
  const { opened } = useMemory();
  const [query, setQuery] = useState("");
  const [including, setIncluding] = useState<string | null>(null);
  const { options, loading, failed } = usePeople(central, query);
  return (
    <div className="w-40 min-w-0 sm:w-72">
      <SearchSelect
        emptyMessage={failed ? "" : copyPt.renewalNobodyFound}
        failed={failed}
        loading={loading}
        minQueryLength={MIN_LETTERS}
        name="person"
        onClear={() => setQuery("")}
        onQueryChange={setQuery}
        onSelect={({ id }) => {
          const found = options.find((option) => option.id === id);
          setQuery("");
          if (!found) return;
          if ("studentId" in found) {
            setIncluding(found.studentId);
            return;
          }
          opened.current = id;
          router.push(found.href);
        }}
        options={options}
        placeholder={copyPt.searchStudents}
        query={query}
        showSearchIcon
        value={null}
      />
      {including && (
        <IncludeInSemester
          key={including}
          onClose={() => setIncluding(null)}
          semesterId={central.semesterId}
          studentId={including}
        />
      )}
    </div>
  );
}
