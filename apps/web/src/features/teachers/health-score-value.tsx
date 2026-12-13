import copyPt from "../../i18n/pt";
import { studentHealthLevel } from "@lazuli/domain";
import { metricNumber } from "./format";

const bands = {
  HEALTHY: { color: "text-success", label: copyPt.healthy },
  ATTENTION: { color: "text-warning", label: copyPt.needsAttention3 },
  PRIORITY: { color: "text-destructive", label: copyPt.priorityMonitoring },
  INSUFFICIENT_DATA: { color: "text-muted-foreground", label: copyPt.noData },
};

export function HealthScoreValue({
  value,
}: {
  value: number | null | undefined;
}): React.JSX.Element {
  const band = bands[studentHealthLevel(value ?? null)];
  return (
    <span className={band.color} title={band.label}>
      {metricNumber(value)}
      <span className="sr-only"> · {band.label}</span>
    </span>
  );
}
