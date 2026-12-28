import { parseAsString, parseAsStringLiteral, useQueryStates } from "nuqs";

import { FORMATION_PATH } from "~/features/class-formation/links";
import { FILTERS, type Filter } from "./model";

/** Which list the previous and next of a person walk. Never names, only where it came from. */
export const LISTS = ["turma", "casos", "sem-turma"] as const;
export type PersonList = (typeof LISTS)[number];
/** The week instead of the cards. Without it in the address, the cards. */
const VIEWS = ["semana"] as const;
type View = (typeof VIEWS)[number] | null;
export type Place = { semester: string | null; filter: Filter; view?: View };

function address(
  path: string,
  { list, ...place }: Place & { list?: PersonList | undefined },
): string {
  const params = new URLSearchParams();
  if (place.semester) params.set("semestre", place.semester);
  if (place.filter !== "todas") params.set("filtro", place.filter);
  if (place.view) params.set("visao", place.view);
  if (list) params.set("lista", list);
  return params.size > 0 ? `${path}?${params.toString()}` : path;
}
export const centralHref = (place: Place): string => address(FORMATION_PATH, place);
export const roomHref = (id: string, place: Place): string =>
  address(`${FORMATION_PATH}/turma/${id}`, place);
export const personHref = (id: string, place: Place & { list?: PersonList | undefined }): string =>
  address(`${FORMATION_PATH}/pessoa/${id}`, place);

export function useLocation(): {
  semester: string | null;
  filter: Filter;
  view: View;
  /** The lead another page sent here. */
  lead: string | null;
  list: PersonList | null;
  setFilter: (filter: Filter) => void;
  setView: (view: View) => void;
  setSemester: (id: string) => void;
} {
  const [{ semestre, filtro, lista, visao, interessado }, set] = useQueryStates({
    semestre: parseAsString,
    filtro: parseAsStringLiteral(FILTERS),
    lista: parseAsStringLiteral(LISTS),
    visao: parseAsStringLiteral(VIEWS),
    interessado: parseAsString,
  });
  return {
    semester: semestre,
    filter: filtro ?? "todas",
    view: visao,
    lead: interessado,
    list: lista,
    setView: (view) => void set({ visao: view }),
    setSemester: (id) => void set({ semestre: id }),
    setFilter: (filter) => void set({ filtro: filter === "todas" ? null : filter }),
  };
}
