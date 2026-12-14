import copyPt from "../../../i18n/pt";
import { CalendarDays } from "lucide-react";
import type { ReactElement } from "react";

import type { AnalyticsCardMeta } from "../card-catalog";
import { CardEmpty, CardFailed, CardFrame, CardLoading } from "../card-frame";
import type { SemesterState } from "./semester";

/** A pedagogical card while its semester is resolved, or when the school has none started. */
export function SemesterPending({
  card,
  state,
}: {
  card: AnalyticsCardMeta;
  state: Exclude<SemesterState, { state: "ready" }>;
}): ReactElement {
  return (
    <CardFrame card={card} period={null}>
      {state.state === "loading" && <CardLoading />}
      {state.state === "failed" && <CardFailed retry={state.retry} />}
      {state.state === "none" && (
        <CardEmpty
          icon={<CalendarDays aria-hidden="true" />}
          title={copyPt.analyticsCardNoSemester}
        />
      )}
    </CardFrame>
  );
}
