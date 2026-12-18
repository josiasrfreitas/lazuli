import { useMemo, useRef, useState, type ReactElement, type ReactNode } from "react";

import { useRouter } from "next/navigation";

import { PagePath, SearchSelect, type PagePathProps, type SearchSelectOption } from "@lazuli/ui";

import copyPt from "../../i18n/pt";
import type { Central } from "./data";
import { personHref } from "./location";
import { useFocusOnArrival, useMemory } from "./memory";
import { roomSchedule, roomTitle, type Board } from "./model";

const MAX_RESULTS = 6;
const MIN_LETTERS = 2;

const plain = (text: string): string =>
  text
    .normalize("NFD")
    .replaceAll(/\p{Diacritic}/gu, "")
    .toLowerCase();

type Found = SearchSelectOption & { href: string };

/** Everyone of the semester, and who studies here and was not placed in it yet. */
function findPeople(
  board: Board | undefined,
  { query, place }: { query: string; place: Central["place"] },
): Found[] {
  const wanted = plain(query.trim());
  if (!board || wanted.length < MIN_LETTERS) return [];
  const rooms = new Map(board.rooms.map((room) => [room.id, room]));
  const placed = board.people.map((person) => {
    const room = rooms.get(person.roomId ?? "");
    return {
      id: person.id,
      label: person.name,
      description: room ? `${roomTitle(room)}, ${roomSchedule(room)}` : copyPt.noClass,
      href: personHref(person.id, place),
    };
  });
  const others = board.unprepared.map(({ studentId, name }) => ({
    id: studentId,
    label: name,
    description: copyPt.renewalNotPlaced,
    href: `/alunos/${studentId}`,
  }));
  return [...placed, ...others]
    .filter(({ label }) => plain(label).includes(wanted))
    .slice(0, MAX_RESULTS);
}

function PersonSearch({ central: { board, place } }: { central: Central }): ReactElement {
  const router = useRouter();
  const { opened } = useMemory();
  const [query, setQuery] = useState("");
  const options = useMemo(() => findPeople(board, { query, place }), [board, place, query]);
  return (
    <div className="w-40 min-w-0 sm:w-72">
      <SearchSelect
        emptyMessage={copyPt.renewalNobodyFound}
        loading={board === undefined}
        minQueryLength={MIN_LETTERS}
        name="person"
        onClear={() => setQuery("")}
        onQueryChange={setQuery}
        onSelect={({ id }) => {
          const found = options.find((option) => option.id === id);
          setQuery("");
          opened.current = id;
          if (found) router.push(found.href);
        }}
        options={options}
        placeholder={copyPt.searchStudents}
        query={query}
        showSearchIcon
        value={null}
      />
    </div>
  );
}

/**
 * One frame for the three levels: the path and the search on the first line, what qualifies the
 * page and its actions on the second. It fills what the top bar leaves, so only its content scrolls.
 */
export function Frame({
  id,
  ready,
  central,
  path,
  pager,
  tools,
  lead,
  actions,
  children,
}: {
  /** Which record is on screen: the focus moves when it changes. */
  id: string;
  ready: boolean;
  central: Central;
  path: PagePathProps;
  pager?: ReactNode;
  tools?: ReactNode;
  lead: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
}): ReactElement {
  const page = useRef<HTMLDivElement>(null);
  useFocusOnArrival(page, { id, ready });
  return (
    <div ref={page} className="flex h-full min-w-0 flex-col gap-3 px-4 pt-4 sm:px-6">
      <header className="grid shrink-0 grid-cols-[minmax(0,1fr)] gap-3">
        <div className="flex min-h-8 flex-wrap items-center gap-x-3 gap-y-2">
          <div className="mr-auto min-w-0">
            <PagePath {...path} />
          </div>
          {pager}
          <PersonSearch central={central} />
          {tools}
        </div>
        <div className="flex min-h-8 flex-wrap items-center gap-x-3 gap-y-2">
          <div className="mr-auto flex max-w-full min-w-0 items-center gap-3">{lead}</div>
          <div className="flex flex-wrap items-center gap-2">{actions}</div>
        </div>
      </header>
      {children}
    </div>
  );
}

/** Four equal columns shared by every level: a room in the school is one of them. */
export const GRID = "grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4";
