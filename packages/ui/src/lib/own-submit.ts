import type { FormEvent } from "react";

/**
 * What opens over the page lives outside the form it was opened from, but React still carries its
 * submit up to that form. Saving here must never save there as well.
 */
export function ownSubmit<E extends FormEvent<HTMLDivElement>>(
  onSubmit?: (event: E) => void,
): (event: E) => void {
  return (event) => {
    onSubmit?.(event);
    event.stopPropagation();
  };
}
