import type { CSSProperties, ReactElement } from "react";
export const TOOLTIP_STYLE = {
  background: "var(--popover)",
  border: "1px solid var(--border)",
  borderRadius: "var(--radius-lg)",
  color: "var(--foreground)",
  fontFamily: "var(--font-numeric)",
  boxShadow: "var(--lz-shadow-md)",
};
export function ChartLegend({ label, color }: { label: string; color: string }): ReactElement {
  return (
    <span className="inline-flex items-center gap-2 text-caption text-muted-foreground">
      <span
        aria-hidden="true"
        className="size-2.5 rounded-full bg-(--legend-color)"
        style={{ "--legend-color": color } as CSSProperties}
      />
      {label}
    </span>
  );
}
