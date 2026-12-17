import type { CSSProperties, ReactElement } from "react";
import type { RouterOutputs } from "@lazuli/api";
export type Analytics = RouterOutputs["finance"]["analytics"];
export const CHART_COLORS = [
  "var(--chart-1)",
  "var(--chart-gold)",
  "var(--chart-3)",
  "var(--muted-foreground)",
];
export const AXIS_STYLE = { fill: "var(--muted-foreground)", fontSize: 12 };
export const TOOLTIP_STYLE = {
  background: "var(--popover)",
  border: "1px solid var(--border)",
  borderRadius: "var(--radius-lg)",
  color: "var(--foreground)",
  fontFamily: "var(--font-numeric)",
  boxShadow: "var(--lz-shadow-md)",
};
const CENTS_PER_UNIT = 100;
export const CHART_HEIGHT = 280;
export function compactMoney(cents: number): string {
  return new Intl.NumberFormat("pt-BR", { notation: "compact", maximumFractionDigits: 1 }).format(
    cents / CENTS_PER_UNIT,
  );
}
export function monthLabel(month: string): string {
  return new Intl.DateTimeFormat("pt-BR", { month: "short", timeZone: "UTC" })
    .format(new Date(`${month}-01`))
    .replace(".", "");
}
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
