import type { ChatUIMessage } from "@lazuli/api";
import {
  Alert,
  AlertContent,
  AlertDescription,
  AlertIcon,
  AlertTitle,
} from "@lazuli/ui/components/alert";
import { Lock } from "lucide-react";
import type { ReactElement } from "react";

import { elementsCopy } from "./copy";

type RevenueOutput = Extract<
  Extract<ChatUIMessage["parts"][number], { type: "tool-revenueByMonth" }>,
  { state: "output-available" }
>["output"];

/** The restricted data classes a tool result can name in a refusal. */
export type RefusedDataClass = Extract<RevenueOutput, { status: "denied" }>["dataClass"];

/** One name per restricted data class; a new class fails to compile until it is named here. */
function dataClassName(dataClass: RefusedDataClass): string {
  const names: Record<RefusedDataClass, string> = {
    "revenue-totals": elementsCopy.revenueDataName,
  };
  return new Map(Object.entries(names)).get(dataClass) ?? "";
}

/**
 * The fixed card for a read refused for lack of permission. Its wording comes from this file and
 * the data class in the typed result, so it is the same whatever the model says around it.
 */
export function PermissionRefusal({ dataClass }: { dataClass: RefusedDataClass }): ReactElement {
  return (
    <Alert role="note" variant="neutral">
      <AlertIcon>
        <Lock aria-hidden="true" />
      </AlertIcon>
      <AlertContent>
        <AlertTitle>
          {elementsCopy.refusalTitle} {dataClassName(dataClass)}
        </AlertTitle>
        <AlertDescription>{elementsCopy.refusalDescription}</AlertDescription>
      </AlertContent>
    </Alert>
  );
}
