export const OVERVIEW_SECTION = "visao-geral";
export const PEDAGOGY_SECTION = "pedagogico";
export const PLANNING_SECTION = "planejamento";
export const SECTIONS = [
  OVERVIEW_SECTION,
  "cadastro",
  PEDAGOGY_SECTION,
  PLANNING_SECTION,
  "financeiro",
] as const;
export type StudentSection = (typeof SECTIONS)[number];
