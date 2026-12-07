/** Rosters longer than this show a name filter. Shared by the attendance review and record view. */
export const ATTENDANCE_SEARCH_THRESHOLD = 8;

/** Accent- and case-insensitive key for matching student names in Portuguese. */
export function rosterSearchKey(value: string): string {
  return value
    .normalize("NFD")
    .replaceAll(/\p{Diacritic}/gu, "")
    .toLocaleLowerCase("pt-BR")
    .trim();
}
