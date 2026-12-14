import { formatMessage } from "../../i18n/format-message";
import copyPt from "../../i18n/pt";
import type { ReactElement, ReactNode } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { formatBRLFromCents } from "~/lib/format";
import {
  AXIS_STYLE,
  CHART_COLORS,
  TOOLTIP_STYLE,
  ChartLegend,
  ChartPanel,
  compactMoney,
  type Analytics,
} from "./chart-shared";

const BAR_CORNER_RADIUS = 4;

const PIE_HEIGHT = 184;
const AGING_HEIGHT = 210;
type PaymentMethod = Analytics["methods"][number] & { label: string };
export function PaymentMethodsChart({
  data,
  actions,
}: {
  data: Analytics;
  actions?: ReactNode;
}): ReactElement {
  const methods = data.methods;
  return (
    <ChartPanel
      actions={methods.length > 0 ? actions : null}
      title={copyPt.meansOfPayment}
      description={formatMessage(copyPt.formatPaymentsReceivedFor, data.year)}
    >
      {methods.length === 0 ? (
        <p className="py-12 text-center text-sm text-muted-foreground">
          {copyPt.noReceiptsAtThisTime}
        </p>
      ) : (
        <>
          <PaymentMethodsPie methods={methods} />
          <dl className="grid gap-2.5">
            {methods.map((row, index) => (
              <div key={row.method} className="flex flex-wrap items-center justify-between gap-2">
                <dt>
                  <ChartLegend
                    label={row.label}
                    color={CHART_COLORS[index % CHART_COLORS.length]!}
                  />
                </dt>
                <dd className="font-numeric text-sm tabular-nums">
                  {formatBRLFromCents(row.receivedCents)}
                  <span className="ms-2 text-caption text-muted-foreground">
                    {formatMessage(
                      copyPt.analyticsPaymentsCount,
                      row.count.toLocaleString("pt-BR"),
                    )}
                  </span>
                </dd>
              </div>
            ))}
          </dl>
        </>
      )}
    </ChartPanel>
  );
}
function PaymentMethodsPie({ methods }: { methods: PaymentMethod[] }): ReactElement {
  return (
    <div
      className="my-3"
      role="img"
      aria-label={copyPt.distributionReceiptsMeansPaymentValuesCaption}
    >
      <ResponsiveContainer width="100%" height={PIE_HEIGHT} minWidth={0}>
        <PieChart accessibilityLayer>
          <Pie
            data={methods}
            dataKey="receivedCents"
            nameKey="label"
            innerRadius={56}
            outerRadius={80}
            paddingAngle={3}
            stroke="var(--card)"
            isAnimationActive={false}
          >
            {methods.map((row, index) => (
              <Cell
                key={row.method}
                fill={CHART_COLORS[index % CHART_COLORS.length] ?? "var(--chart-1)"}
              />
            ))}
          </Pie>
          <Tooltip
            contentStyle={TOOLTIP_STYLE}
            formatter={(value) => formatBRLFromCents(Number(value))}
          />
        </PieChart>
      </ResponsiveContainer>
    </div>
  );
}
export function AgingChart({
  data,
  actions,
}: {
  data: Analytics;
  actions?: ReactNode;
}): ReactElement {
  // Nothing overdue draws no bars: a sentence instead of an axis of zeros.
  if (data.aging.every((row) => row.balanceCents === 0))
    return (
      <ChartPanel title={copyPt.delayTime} description={copyPt.currentOverdueBalanceAllYears}>
        <p className="py-12 text-center text-sm text-muted-foreground">
          {copyPt.analyticsCardNoOverdueDescription}
        </p>
      </ChartPanel>
    );
  return (
    <ChartPanel
      actions={actions}
      title={copyPt.delayTime}
      description={copyPt.currentOverdueBalanceAllYears}
    >
      <AgingBarPlot aging={data.aging} />
      <dl className="mt-5 grid grid-cols-2 gap-4">
        {data.aging.map((row) => (
          <div key={row.label}>
            <dt className="text-caption text-muted-foreground">
              {row.label} · {row.count.toLocaleString("pt-BR")} {copyPt.installments2}
            </dt>
            <dd className="mt-1 font-numeric text-sm font-medium tabular-nums">
              {formatBRLFromCents(row.balanceCents)}
            </dd>
          </div>
        ))}
      </dl>
    </ChartPanel>
  );
}
function AgingBarPlot({ aging }: { aging: Analytics["aging"] }): ReactElement {
  return (
    <div
      className="mt-6"
      role="img"
      aria-label={copyPt.oversoldBalanceGroupedDaysDelayDetailedValuesBelow}
    >
      <ResponsiveContainer width="100%" height={AGING_HEIGHT} minWidth={0}>
        <BarChart data={aging} layout="vertical" margin={{ left: 0, right: 16 }} accessibilityLayer>
          <CartesianGrid horizontal={false} stroke="var(--chart-grid)" strokeDasharray="3 5" />
          <XAxis
            type="number"
            tickFormatter={compactMoney}
            tick={AXIS_STYLE}
            axisLine={false}
            tickLine={false}
          />
          <YAxis
            type="category"
            dataKey="label"
            width={94}
            tick={AXIS_STYLE}
            axisLine={false}
            tickLine={false}
          />
          <Tooltip
            contentStyle={TOOLTIP_STYLE}
            formatter={(value) => formatBRLFromCents(Number(value))}
            cursor={{ fill: "var(--muted)" }}
          />
          <Bar
            dataKey="balanceCents"
            name="Saldo vencido"
            fill="var(--warning)"
            radius={[0, BAR_CORNER_RADIUS, BAR_CORNER_RADIUS, 0]}
            maxBarSize={20}
            isAnimationActive={false}
          />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
