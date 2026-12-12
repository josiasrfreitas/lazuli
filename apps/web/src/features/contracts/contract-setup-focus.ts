/** Focus management for the contract wizard: invalid fields first, then the first field. */
export function focusPanel(panel: HTMLDivElement | null, invalidOnly = false): void {
  requestAnimationFrame(() => {
    if (focusInvalidField(panel)) return;
    if (!invalidOnly) focusFirstField(panel);
  });
}

function focusInvalidField(panel: HTMLDivElement | null): boolean {
  const target = invalidTarget(panel);
  if (!target) return false;
  for (
    let ancestor = target.parentElement;
    ancestor && ancestor !== panel;
    ancestor = ancestor.parentElement
  ) {
    if (ancestor instanceof HTMLDetailsElement) ancestor.open = true;
  }
  target.focus();
  target.scrollIntoView({ block: "nearest" });
  return true;
}

function invalidTarget(panel: HTMLDivElement | null): HTMLElement | null | undefined {
  const invalid = panel?.querySelector<HTMLElement>('[aria-invalid="true"]');
  const bookIndex = invalid?.dataset.invalidBook;
  const emptyBook =
    bookIndex === undefined
      ? null
      : invalid?.querySelector<HTMLElement>(`[name="material-stage-${bookIndex}"]`);
  return (
    emptyBook ??
    invalid?.querySelector<HTMLElement>('input:not([type="hidden"]), button, textarea') ??
    invalid
  );
}

function focusFirstField(panel: HTMLDivElement | null): void {
  panel?.scrollTo({ top: 0 });
  panel?.closest("form")?.scrollTo({ top: 0 });
  const first =
    panel?.querySelector<HTMLElement>(
      'input:not([type="hidden"]), textarea, [data-slot="segmented-control"] button',
    ) ?? panel?.querySelector<HTMLElement>("h2");
  first?.focus({ preventScroll: true });
}
