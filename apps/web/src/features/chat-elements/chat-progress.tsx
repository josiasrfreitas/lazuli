import type { ReactElement } from "react";
import type { ChatUIMessage } from "@lazuli/api";
import copyPt from "../../i18n/pt";
import { formatMessage } from "../../i18n/format-message";
import { AnswerOutline } from "./answer-outline";
import motion from "./motion.module.css";

type Aggregate = Extract<
  ChatUIMessage["parts"][number],
  { type: "data-catalog" }
>["data"]["aggregate"];
type Stage = { title?: string; aggregate?: Aggregate; building?: "chart" | "table" };
const list = new Intl.ListFormat("pt-BR");
function labels(values: string[]): string {
  return list.format(values.map((value) => value.toLocaleLowerCase("pt-BR")));
}

function progressMessages({ title, aggregate, building }: Stage): [string, string?] {
  if (building) return [building === "chart" ? copyPt.chatBuildingChart : copyPt.chatBuildingTable];
  if (aggregate) {
    const calculating = formatMessage(copyPt.chatCalculating, labels(aggregate.measures));
    return aggregate.axes.length > 1
      ? [formatMessage(copyPt.chatCrossing, labels(aggregate.axes)), calculating]
      : [calculating];
  }
  return [title ? formatMessage(copyPt.chatReading, title) : copyPt.chatUnderstanding];
}

/** What is being done, over a light drawing of the answer that takes its place. */
export function ChatProgress(stage: Stage): ReactElement {
  const [first, second] = progressMessages(stage);
  return (
    <div className="grid min-w-0 gap-3">
      <div role="status" aria-live="polite" className="grid text-muted-foreground">
        <span className="sr-only">{first}</span>
        <span aria-hidden="true" className={second ? motion.progress : undefined}>
          {first}
        </span>
        {second && (
          <span aria-hidden="true" className={motion.alternate}>
            {second}
          </span>
        )}
      </div>
      <AnswerOutline kind={stage.building ?? "chart"} />
    </div>
  );
}
