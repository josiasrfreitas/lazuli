export type FollowUpSelection = { kind: "intervention" | "occurrence"; id: string };
export type SelectFollowUp = (selection: FollowUpSelection) => void;
const RECORD_PATTERN =
  /^(intervention|occurrence):([\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12})$/i;
export function parseFollowUpSelection(value: string): FollowUpSelection | null {
  const match = RECORD_PATTERN.exec(value);
  if (!match || (match[1] !== "intervention" && match[1] !== "occurrence") || !match[2])
    return null;
  return { kind: match[1], id: match[2] };
}
export function studentFollowUpHref(studentId: string, selection?: FollowUpSelection): string {
  const query = new URLSearchParams({ secao: "pedagogico" });
  if (selection) query.set("registro", `${selection.kind}:${selection.id}`);
  return `/alunos/${encodeURIComponent(studentId)}?${query.toString()}#acompanhamento`;
}
/** The teacher workspace opens the same record on its own student page. */
export function teacherFollowUpHref(studentId: string, selection?: FollowUpSelection): string {
  const query = new URLSearchParams();
  if (selection) query.set("registro", `${selection.kind}:${selection.id}`);
  const search = query.toString();
  return `/professor/alunos/${encodeURIComponent(studentId)}${search ? `?${search}` : ""}#acompanhamento`;
}
/** Picks the student route of the area the user is working in. */
export function followUpHrefFor(
  pathname: string,
  target: { studentId: string; selection?: FollowUpSelection },
): string {
  const { studentId, selection } = target;
  return pathname.startsWith("/professor")
    ? teacherFollowUpHref(studentId, selection)
    : studentFollowUpHref(studentId, selection);
}
