import { useEffect, useId } from "react";
import { forgetDiscardScope } from "./discard-guard";

/**
 * Identifies one form that spans steps or dialogs. Call it where the draft lives and put the value
 * in `data-discard-scope` on every `DialogContent` of that form.
 */
export function useDiscardScope(): string {
  const scope = useId();
  useEffect(() => () => forgetDiscardScope(scope), [scope]);
  return scope;
}
