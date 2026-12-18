import { parseAsString, parseAsStringLiteral, useQueryStates } from "nuqs";

import { formationUrl } from "~/features/class-organization/links";
import { FILTERS, type Filter, type Room } from "./model";

export const CENTRAL_PATH = "/turmas/rematricula";

/** Which list the previous and next of a person walk. Never names, only where it came from. */
export const LISTS = ["turma", "casos", "sem-turma"] as const;
export type PersonList = (typeof LISTS)[number];
export type Place = { semester: string | null; filter: Filter };

function address(
  path: string,
  { list, ...place }: Place & { list?: PersonList | undefined },
): string {
  const params = new URLSearchParams();
  if (place.semester) params.set("semestre", place.semester);
  if (place.filter !== "todas") params.set("filtro", place.filter);
  if (list) params.set("lista", list);
  return params.size > 0 ? `${path}?${params.toString()}` : path;
}
export const centralHref = (place: Place): string => address(CENTRAL_PATH, place);
export const roomHref = (id: string, place: Place): string =>
  address(`${CENTRAL_PATH}/turma/${id}`, place);
export const personHref = (id: string, place: Place & { list?: PersonList | undefined }): string =>
  address(`${CENTRAL_PATH}/pessoa/${id}`, place);

/** A room that was not published has no page of its own yet. */
export const systemRoomHref = ({ id, classId }: Room, semester: string): string =>
  classId ? `/turmas/${classId}` : formationUrl({ semestre: semester, turma: id });

export function useLocation(): {
  semester: string | null;
  filter: Filter;
  list: PersonList | null;
  setFilter: (filter: Filter) => void;
} {
  const [{ semestre, filtro, lista }, set] = useQueryStates({
    semestre: parseAsString,
    filtro: parseAsStringLiteral(FILTERS),
    lista: parseAsStringLiteral(LISTS),
  });
  return {
    semester: semestre,
    filter: filtro ?? "todas",
    list: lista,
    setFilter: (filter) => void set({ filtro: filter === "todas" ? null : filter }),
  };
}
