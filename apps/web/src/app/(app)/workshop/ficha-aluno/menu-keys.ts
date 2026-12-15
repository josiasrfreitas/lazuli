import type { KeyboardEvent } from "react";

/** Arrow keys, Home, End and first letter inside a `role="menu"`. */
export function moveInMenu(event: KeyboardEvent<HTMLElement>): void {
  const items = [...event.currentTarget.querySelectorAll<HTMLElement>('[role="menuitem"]')];
  const current = items.findIndex((item) => item === document.activeElement);
  const next = targetIndex(event.key, { current, items });
  if (next === null) return;
  event.preventDefault();
  event.stopPropagation();
  items[next]?.focus();
}

function targetIndex(
  key: string,
  { current, items }: { current: number; items: HTMLElement[] },
): number | null {
  const count = items.length;
  if (key === "ArrowDown") return (current + 1) % count;
  if (key === "ArrowUp") return current <= 0 ? count - 1 : current - 1;
  if (key === "Home") return 0;
  if (key === "End") return count - 1;
  if (!/^\p{L}$/u.test(key)) return null;
  const letter = key.toLocaleLowerCase("pt-BR");
  for (let step = 1; step <= count; step += 1) {
    const index = (Math.max(current, 0) + step) % count;
    if (items[index]?.textContent.trim().toLocaleLowerCase("pt-BR").startsWith(letter))
      return index;
  }
  return null;
}
