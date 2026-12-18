import type { ReactElement } from "react";

import { X } from "lucide-react";

import { Button } from "@lazuli/ui";

import { formatMessage } from "../../i18n/format-message";
import copyPt from "../../i18n/pt";

/** The one sign that something is not known about people here. It shows them, and all again. */
export function GapsButton({
  amount,
  on,
  toggle,
}: {
  amount: number;
  on: boolean;
  toggle: () => void;
}): ReactElement | null {
  if (amount === 0 && !on) return null;
  return (
    <Button
      aria-pressed={on}
      className="lz-arrive tabular-nums"
      onClick={toggle}
      size="sm"
      variant={on ? "secondary" : "ghost"}
    >
      {formatMessage(copyPt.renewalWithGaps, amount)}
      {on && <X aria-hidden="true" />}
    </Button>
  );
}
