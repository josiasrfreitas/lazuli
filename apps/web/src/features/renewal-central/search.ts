import type { SearchSelectOption } from "@lazuli/ui";

import copyPt from "../../i18n/pt";
import {
  bornOn,
  studentDetails,
  type RegisteredStudent,
} from "~/features/class-formation/student-details";
import { personHref, type Place } from "./location";
import { isOver, roomSchedule, roomTitle, type Board } from "./model";

const MAX_RESULTS = 6;
export const MIN_LETTERS = 2;

const plain = (text: string): string =>
  text
    .normalize("NFD")
    .replaceAll(/\p{Diacritic}/gu, "")
    .toLowerCase();

/** Every word, in any order: a middle name left out still finds the person. */
function matcher(query: string): (name: string) => boolean {
  const words = plain(query).split(/\s+/u).filter(Boolean);
  return (name) => {
    const text = plain(name);
    return words.every((word) => text.includes(word));
  };
}

/** Choosing someone opens their page, or the form that brings them into the semester. */
export type Found = SearchSelectOption & ({ href: string } | { studentId: string });

type Search = {
  query: string;
  place: Place;
  /** Registered and without a proposal here, as the server found them. */
  students: readonly RegisteredStudent[];
  /** The students answer an earlier query, while the new one is on its way. */
  stale: boolean;
};

function placedPeople(board: Board, { query, place }: Search): Found[] {
  const matches = matcher(query);
  const rooms = new Map(board.rooms.map((room) => [room.id, room]));
  return board.people
    .filter(({ name }) => matches(name))
    .slice(0, MAX_RESULTS)
    .map((person) => {
      const room = rooms.get(person.roomId ?? "");
      return {
        id: person.id,
        label: person.name,
        description: [
          room ? `${roomTitle(room)}, ${roomSchedule(room)}` : copyPt.noClass,
          bornOn(person.birthDate),
        ]
          .filter(Boolean)
          .join(" · "),
        href: personHref(person.id, place),
      };
    });
}

/** Who can still come in. The ones the board knows are shown before the server answers. */
function otherStudents(board: Board, { query, students, stale }: Search): Found[] {
  const matches = matcher(query);
  const over = isOver(board);
  const invite = over ? copyPt.renewalNotPlaced : copyPt.renewalIncludeHere;
  const placed = new Set(board.people.map((person) => person.studentId));
  const registered = new Map(
    students.filter(({ name }) => !stale || matches(name)).map((student) => [student.id, student]),
  );
  const known = board.unprepared
    .filter(({ studentId, name }) => registered.has(studentId) || matches(name))
    .map(({ studentId, name, birthDate }) => ({ id: studentId, name, birthDate }));
  const rows = new Map(
    [
      ...known,
      ...[...registered.values()].map(({ id, name, birthDate }) => ({ id, name, birthDate })),
    ].map((row) => [row.id, row]),
  );
  return [...rows.values()]
    .filter(({ id }) => !placed.has(id))
    .slice(0, MAX_RESULTS)
    .map(({ id, name, birthDate }) => {
      const student = registered.get(id);
      const details = student ? studentDetails(student) : bornOn(birthDate);
      return {
        id,
        label: name,
        description: [student?.entered.length ? copyPt.renewalAlreadyIn : invite, details]
          .filter(Boolean)
          .join(" · "),
        ...(over ? { href: `/alunos/${id}` } : { studentId: id }),
      };
    });
}

/** Everyone of the semester first, then who is registered and is not in it. */
export function findPeople(board: Board | undefined, search: Search): Found[] {
  if (!board || search.query.trim().length < MIN_LETTERS) return [];
  return [...placedPeople(board, search), ...otherStudents(board, search)];
}
