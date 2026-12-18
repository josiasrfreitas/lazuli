export const academicPeriodsUrl = "/aulas?visao=academico&configurar=semestres";
export const FORMATION_PATH = "/turmas/formacao";

type Values = Record<string, string | string[] | undefined>;

function address(path: string, params: URLSearchParams): string {
  return params.size > 0 ? `${path}?${params.toString()}` : path;
}

/** The record an old address opened beside the list has a page of its own now. */
const RECORDS = [
  ["turma", "turma"],
  ["alunoFormacao", "pessoa"],
] as const;
const WEEK = "semana";
const REPLACED = ["turma", "alunoFormacao", "leadFormacao", "vinculos", "saidaVinculo"];

/** Any of the parameters of the screen this one replaced. */
export const isOldFormationAddress = (values: Values): boolean =>
  REPLACED.some((key) => values[key] !== undefined) ||
  (values.visao !== undefined && values.visao !== WEEK);

function filterOf({ saidaVinculo, vinculos }: Values): string | null {
  if (saidaVinculo) return "saem";
  return vinculos === "blocked" ? "atencao" : null;
}

/** The place that does today what an old class formation address did. */
export function formationUrl(values: Values): string {
  const { semestre, visao, leadFormacao } = values;
  if (visao === "calendar") return academicPeriodsUrl;
  const params = new URLSearchParams();
  if (typeof semestre === "string") params.set("semestre", semestre);
  for (const [key, page] of RECORDS) {
    const id = values[key];
    if (typeof id === "string" && id)
      return address(`${FORMATION_PATH}/${page}/${encodeURIComponent(id)}`, params);
  }
  const filter = filterOf(values);
  if (filter) params.set("filtro", filter);
  if (visao === "agenda" || visao === WEEK) params.set("visao", WEEK);
  if (typeof leadFormacao === "string") params.set("interessado", leadFormacao);
  return address(FORMATION_PATH, params);
}

/** The same page and the same parameters, at the address that stayed. */
export function renewalUrl(path: readonly string[], values: Values): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(values))
    for (const one of [value ?? []].flat()) params.append(key, one);
  return address(
    [FORMATION_PATH, ...path.map((part) => encodeURIComponent(part))].join("/"),
    params,
  );
}
