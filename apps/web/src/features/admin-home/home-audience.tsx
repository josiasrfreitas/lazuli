import copyPt from "../../i18n/pt";
import type { ReactElement } from "react";
import { Cell, Pie, PieChart, ResponsiveContainer } from "recharts";
import { ArrowRight } from "lucide-react";
import type { HomeData } from "./home-parts";
import { useChartEntrance } from "./use-chart-entrance";
import styles from "./home-audience.module.css";

type AgeGroups = HomeData["studentAges"];
const COLORS: Record<string, string> = {
  children: "var(--chart-2)",
  teens: "var(--chart-3)",
  adults: "var(--chart-1)",
  unknown: "var(--muted-foreground)",
};
const PERCENT = 100;

export function StudentAgeChart({
  groups,
  total,
}: {
  groups: AgeGroups;
  total: number;
}): ReactElement {
  const animate = useChartEntrance();
  const knownGroups = groups.filter((group) => group.id !== "unknown" || group.count > 0);
  const slices = groups.filter((group) => group.count > 0);
  return (
    <div className={styles.ages}>
      <div className={styles.donut}>
        <div className={styles.donutPlot} aria-hidden="true">
          <ResponsiveContainer width="100%" height="100%" minWidth={0}>
            <PieChart>
              <Pie
                data={slices}
                dataKey="count"
                nameKey="label"
                cx="50%"
                cy="50%"
                innerRadius="72%"
                outerRadius="96%"
                startAngle={90}
                endAngle={-270}
                paddingAngle={slices.length > 1 ? 2 : 0}
                stroke="none"
                isAnimationActive={animate}
                animationBegin={180}
                animationDuration={650}
                animationEasing="ease-out"
              >
                {slices.map((group) => (
                  <Cell key={group.id} fill={COLORS[group.id] ?? "var(--muted-foreground)"} />
                ))}
              </Pie>
            </PieChart>
          </ResponsiveContainer>
        </div>
        <div className={styles.total}>
          <strong>{total.toLocaleString("pt-BR")}</strong>
          <span>{copyPt.active2}</span>
        </div>
      </div>
      <AgeLegend groups={knownGroups} total={total} />
    </div>
  );
}

function AgeLegend({ groups, total }: { groups: AgeGroups; total: number }): ReactElement {
  if (total === 0) return <p className={styles.empty}>{copyPt.noActiveStudents}</p>;
  return (
    <dl className={styles.ageLegend} aria-label={copyPt.activeStudentsByAgeGroup}>
      {groups.map((group) => (
        <div key={group.id}>
          <dt>
            <svg width="7" height="7" aria-hidden="true">
              <circle cx="3.5" cy="3.5" r="3.5" fill={COLORS[group.id]} />
            </svg>
            {group.label}
          </dt>
          <dd>{group.count.toLocaleString("pt-BR")}</dd>
        </div>
      ))}
    </dl>
  );
}

export function LeadConversion({ data }: { data: HomeData["leadConversion"] }): ReactElement {
  const rate = data.leads > 0 ? data.converted / data.leads : 0;
  const month = new Intl.DateTimeFormat("pt-BR", { month: "long", timeZone: "UTC" }).format(
    new Date(`${data.month}-01T12:00:00Z`),
  );
  return (
    <div className={styles.conversion}>
      <div className={styles.conversionTop}>
        <strong>
          {data.leads > 0
            ? new Intl.NumberFormat("pt-BR", { style: "percent", maximumFractionDigits: 1 }).format(
                rate,
              )
            : "—"}
        </strong>
        <span>
          {copyPt.theLeadsOf} {month}
        </span>
      </div>
      <svg
        className={styles.conversionTrack}
        viewBox="0 0 100 8"
        preserveAspectRatio="none"
        aria-hidden="true"
      >
        <rect width="100" height="8" rx="2" fill="var(--muted)" />
        <rect width={rate * PERCENT} height="8" rx="2" fill="currentColor" />
      </svg>
      <div
        className={styles.conversionFlow}
        aria-label={copyPt.conversionRegisteredLeadsMonthLinkedStudents}
      >
        <span>
          <strong>{data.leads}</strong> {copyPt.leadsLabel}
        </span>
        <ArrowRight aria-hidden="true" />
        <span>
          <strong>{data.converted}</strong> {copyPt.withLinkedStudent}
        </span>
      </div>
      {data.leads === 0 && <p className={styles.empty}>{copyPt.noRegisteredLeadsInTheMonth}</p>}
    </div>
  );
}
