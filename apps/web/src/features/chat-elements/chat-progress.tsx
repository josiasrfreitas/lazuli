import type { ReactElement } from "react";
import copyPt from "../../i18n/pt";
import { formatMessage } from "../../i18n/format-message";
import motion from "./motion.module.css";

export function ChatProgress({
  title,
  building,
}: {
  title?: string;
  building?: boolean;
}): ReactElement {
  const [first, second] = progressMessages(title, building);
  return (
    <div role="status" aria-live="polite" className="grid text-muted-foreground">
      <span className="sr-only">{first}</span>
      <span aria-hidden="true" className={motion.progress}>
        {first}
      </span>
      <span aria-hidden="true" className={motion.alternate}>
        {second}
      </span>
    </div>
  );
}

function progressMessages(
  title: string | undefined,
  building: boolean | undefined,
): [string, string] {
  if (building) return [copyPt.chatBuilding, copyPt.chatOrganizing];
  if (title)
    return [formatMessage(copyPt.chatReading, title), formatMessage(copyPt.chatWaiting, title)];
  return [copyPt.chatUnderstanding, copyPt.chatIdentifying];
}
