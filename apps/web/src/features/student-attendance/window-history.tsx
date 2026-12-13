import copyPt from "../../i18n/pt";
import type { ReactElement } from "react";
import type { AttendanceStatus } from "./staff-section";
export function AttendanceWindowHistory({
  windows,
}: {
  windows: AttendanceStatus["windows"];
}): ReactElement | null {
  if (windows.length === 0) return null;
  return (
    <details className="text-sm">
      <summary className="cursor-pointer text-muted-foreground">{copyPt.recentLinks}</summary>
      <ol className="mt-3 grid gap-3">
        {windows.map((window) => (
          <li key={window.id} className="grid gap-1 border-l border-border pl-3">
            <p>
              {copyPt.openedBy} {window.openedBy.name} · {dateTime(window.openedAt)}
            </p>
            <p className="text-caption text-muted-foreground">
              {copyPt.validityUpTo} {dateTime(window.expiresAt)}
            </p>
            {window.closedAt ? (
              <p className="text-caption text-muted-foreground">
                {copyPt.closedBy} {window.closedBy?.name ?? copyPt.unregisteredAuthor} ·{" "}
                {dateTime(window.closedAt)}
              </p>
            ) : (
              <p className="text-caption text-muted-foreground">
                {window.active ? copyPt.receivingStatements : copyPt.timeLimitClosed}
              </p>
            )}
          </li>
        ))}
      </ol>
      <p className="mt-2 text-caption text-muted-foreground">
        {copyPt.upTo20MoreRecentLinksFromThisMeeting}
      </p>
    </details>
  );
}
function dateTime(date: Date): string {
  return date.toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" });
}
