"use client";

import copyPt from "../../i18n/pt";
import { SegmentedControl, SegmentedControlItem } from "@lazuli/ui";
import { useSearchParams } from "next/navigation";
import type { ReactElement, ReactNode } from "react";

import { AgingChart, PaymentMethodsChart } from "../finance-analytics/distribution-charts";
import type { Analytics } from "../finance-analytics/chart-shared";
import type { Indicators, Period, Retention } from "../pedagogical-analytics/model";
import { cardMeta, type AnalyticsCardId, type CardSize } from "./card-catalog";
import { CardFailed, CardFrame, CardLoading } from "./card-frame";
import styles from "./cards.module.css";
import { CompositionView } from "./cards/composition-card";
import { DemandView } from "./cards/demand-card";
import { IndicatorsView } from "./cards/indicators-card";
import { OverdueView, type OverdueRow } from "./cards/overdue-card";
import { PositionView, type Snapshot } from "./cards/position-card";
import { RetentionView } from "./cards/retention-card";

/*
 * Laboratory of the Analytics cards at volume (issue #365): every card's body drawn with
 * synthetic results in three scenarios — dense (many stages, long names, large amounts, tables at
 * their limit), sparse (students counted but no attendance, grades or score; nothing overdue)
 * and the states of a read (loading, failed). Nothing here reads the database; the numbers are
 * invented and say so. SYSTEM_ADMIN only, outside the navigation.
 */

type Scenario = "denso" | "esparso" | "estados";
const SCENARIOS: Record<Scenario, string> = {
  denso: copyPt.analyticsLabDense,
  esparso: copyPt.analyticsLabSparse,
  estados: copyPt.analyticsLabStates,
};

const semester: Period = {
  id: "lab-2027-1",
  period: "2027.1",
  previous: "2026.2",
  start: "2027-02-01",
  end: "2027-07-10",
};

type Group = Indicators["groups"][number];
type Part = Group["components"][number];

// One age band at volume, and how few students it has in the sparse scenario.
type Band = Omit<Group, "id" | "components"> & {
  sparseBase: number;
  parts: Record<Part["key"], number | null>;
};

const WEIGHTS: Record<Part["key"], number> = {
  attendance: 35,
  grades: 30,
  occurrences: 20,
  interventions: 15,
};

/** In the order the server sends them (by label), so the cards' own ordering is exercised. */
const BANDS: Band[] = [
  {
    label: "12 a 17 anos",
    base: 2946,
    sparseBase: 118,
    score: { value: 79.4, covered: 2920 },
    attendance: { value: 68.4, covered: 2933 },
    grades: { value: 90.4, covered: 2907 },
    occurrences: { value: 237, covered: 2933 },
    parts: { attendance: 68.4, grades: 79.4, occurrences: 90.4, interventions: 64.4 },
  },
  {
    label: "18 anos ou mais",
    base: 1587,
    sparseBase: 63,
    score: { value: 86.4, covered: 1548 },
    attendance: { value: 75.4, covered: 1561 },
    grades: { value: 97.4, covered: 1535 },
    occurrences: { value: 334, covered: 1561 },
    parts: { attendance: 75.4, grades: 86.4, occurrences: 97.4, interventions: 71.4 },
  },
  {
    label: "Até 11 anos",
    base: 1318,
    sparseBase: 42,
    score: { value: 72.4, covered: 1305 },
    attendance: { value: 61.4, covered: 1318 },
    grades: { value: 83.4, covered: 1292 },
    occurrences: { value: 140, covered: 1318 },
    parts: { attendance: 61.4, grades: 72.4, occurrences: 83.4, interventions: 94.4 },
  },
  {
    label: "Idade não informada",
    base: 211,
    sparseBase: 7,
    score: { value: 93.4, covered: 159 },
    attendance: { value: 82.4, covered: 172 },
    grades: { value: null, covered: 0 },
    occurrences: { value: 431, covered: 172 },
    parts: { attendance: 82.4, grades: 93.4, occurrences: null, interventions: null },
  },
];

const parts = (band: Band, sparse: boolean): Part[] =>
  (Object.keys(WEIGHTS) as Part["key"][]).map((key) => ({
    key,
    weight: WEIGHTS[key],
    value: sparse ? null : band.parts[key],
  }));

const empty = { value: null, covered: 0 };

// The sparse scenario is production's today: students counted, nothing recorded about them.
const groups = (sparse: boolean): Group[] =>
  BANDS.map(({ sparseBase, parts: _parts, ...band }, index) => ({
    ...band,
    id: `faixa-${index}`,
    components: parts(BANDS[index]!, sparse),
    ...(sparse && {
      base: sparseBase,
      score: empty,
      attendance: empty,
      grades: empty,
      occurrences: { value: 0, covered: 0 },
    }),
  }));

const LONG_STAGES = [
  "Essentials 1",
  "Essentials 2",
  "Essentials 3 · turma intensiva de sábado pela manhã",
  "Teens Starter",
  "Teens 1",
  "Teens 2",
  "Teens 3",
  "Kids Discovery A",
  "Kids Discovery B",
  "Kids Adventure",
  "Pre-Intermediate",
  "Intermediate 1",
  "Intermediate 2",
  "Upper-Intermediate · preparatório para certificação internacional",
  "Advanced 1",
  "Advanced 2",
  "Proficiency",
  "Business English",
  "Conversation Club",
  "Exam Prep · Cambridge B2 First",
  "Exam Prep · Cambridge C1 Advanced",
  "TOEFL iBT",
  "IELTS Academic",
  "Português para estrangeiros",
];

// Queue sizes for the stages above, in order: a long tail past what any card shows.
const QUEUE: { waiting: number; ppt: number; unspecified: number }[] = [
  { waiting: 0, ppt: 0, unspecified: 0 },
  { waiting: 17, ppt: 5, unspecified: 1 },
  { waiting: 34, ppt: 1, unspecified: 2 },
  { waiting: 10, ppt: 6, unspecified: 3 },
  { waiting: 27, ppt: 2, unspecified: 0 },
  { waiting: 3, ppt: 7, unspecified: 1 },
  { waiting: 20, ppt: 3, unspecified: 2 },
  { waiting: 37, ppt: 8, unspecified: 3 },
  { waiting: 13, ppt: 4, unspecified: 0 },
  { waiting: 30, ppt: 0, unspecified: 1 },
  { waiting: 6, ppt: 5, unspecified: 2 },
  { waiting: 23, ppt: 1, unspecified: 3 },
  { waiting: 40, ppt: 6, unspecified: 0 },
  { waiting: 16, ppt: 2, unspecified: 1 },
  { waiting: 33, ppt: 7, unspecified: 2 },
  { waiting: 9, ppt: 3, unspecified: 3 },
  { waiting: 26, ppt: 8, unspecified: 0 },
  { waiting: 2, ppt: 4, unspecified: 1 },
  { waiting: 19, ppt: 0, unspecified: 2 },
  { waiting: 36, ppt: 5, unspecified: 3 },
  { waiting: 12, ppt: 1, unspecified: 0 },
  { waiting: 29, ppt: 6, unspecified: 1 },
  { waiting: 5, ppt: 2, unspecified: 2 },
  { waiting: 22, ppt: 7, unspecified: 3 },
];

const demand = LONG_STAGES.map((label, index) => ({
  id: `stage-${index}`,
  label,
  ...QUEUE[index]!,
}));

const retention: Retention = {
  ...semester,
  groupId: "school",
  label: "A escola toda",
  base: 6062,
  transferred: 211,
  both: 5188,
  entrants: 1204,
  entrantExits: 37,
  originOnly: 874,
  exited: 611,
  pending: 263,
  terminated: 148,
  due: 2315,
  renewed: 1978,
};

const SNAPSHOT: Snapshot = {
  expectedThisMonthCents: 1_234_567_890,
  receivedThisMonthCents: 987_654_321,
  overdueCents: 312_456_789,
  ageBuckets: {
    days1To7Cents: 12_345_678,
    days8To30Cents: 45_678_901,
    days30PlusCents: 254_432_210,
  },
};

const NOTHING: Snapshot = {
  expectedThisMonthCents: 0,
  receivedThisMonthCents: 0,
  overdueCents: 0,
  ageBuckets: { days1To7Cents: 0, days8To30Cents: 0, days30PlusCents: 0 },
};

// The longest-overdue installments, with long payer names and several beneficiaries.
const OVERDUE: OverdueRow[] = [
  {
    pagador: "Maria Eduarda Albuquerque de Vasconcelos Cavalcanti",
    beneficiarios: "Maria Júnior, Ana Luísa Cavalcanti, Pedro Henrique Cavalcanti",
    vencimento: "2025-01-10",
    dias_atraso: 912,
    saldo: 18_750.55,
  },
  {
    pagador: "João Pedro Nascimento",
    beneficiarios: "Filho de João",
    vencimento: "2025-02-10",
    dias_atraso: 875,
    saldo: 17_516.05,
  },
  {
    pagador: "Ana Clara Figueiredo Montenegro",
    beneficiarios: "Filho de Ana",
    vencimento: "2025-03-10",
    dias_atraso: 838,
    saldo: 16_281.55,
  },
  {
    pagador: "Luiz Fernando de Oliveira Bragança",
    beneficiarios: "Luiz Júnior, Ana Luísa Bragança, Pedro Henrique Bragança",
    vencimento: "2025-04-10",
    dias_atraso: 801,
    saldo: 15_047.05,
  },
  {
    pagador: "Beatriz Souza",
    beneficiarios: "Filho de Beatriz",
    vencimento: "2025-05-10",
    dias_atraso: 764,
    saldo: 13_812.55,
  },
  {
    pagador: "Rafael Henrique Toledo Assunção",
    beneficiarios: "Filho de Rafael",
    vencimento: "2025-06-10",
    dias_atraso: 727,
    saldo: 12_578.05,
  },
  {
    pagador: "Camila Ribeiro",
    beneficiarios: "Camila Júnior, Ana Luísa Ribeiro, Pedro Henrique Ribeiro",
    vencimento: "2025-07-10",
    dias_atraso: 690,
    saldo: 11_343.55,
  },
  {
    pagador: "Gustavo Moreira Lins de Albuquerque",
    beneficiarios: "Filho de Gustavo",
    vencimento: "2025-08-10",
    dias_atraso: 653,
    saldo: 10_109.05,
  },
  {
    pagador: "Helena Duarte",
    beneficiarios: "Filho de Helena",
    vencimento: "2025-09-10",
    dias_atraso: 616,
    saldo: 8874.55,
  },
  {
    pagador: "Otávio Carvalho Pimentel",
    beneficiarios: "Otávio Júnior, Ana Luísa Pimentel, Pedro Henrique Pimentel",
    vencimento: "2025-10-01",
    dias_atraso: 579,
    saldo: 7640.05,
  },
];

const NORMAL_ROWS = 5;

const AGING: Analytics["aging"] = [
  { label: "Até 30 dias", balanceCents: 58_024_579, count: 1311 },
  { label: "31 a 60 dias", balanceCents: 21_450_000, count: 402 },
  { label: "61 a 90 dias", balanceCents: 9_870_120, count: 188 },
  { label: "Mais de 90 dias", balanceCents: 223_112_090, count: 2904 },
];

// Eight methods, more than the chart's palette has colours.
const METHODS: Analytics["methods"] = [
  { method: "pix", label: "Pix", receivedCents: 1_200_000_000, count: 4000 },
  {
    method: "boleto",
    label: "Boleto bancário registrado",
    receivedCents: 600_000_000,
    count: 3700,
  },
  {
    method: "credito",
    label: "Cartão de crédito parcelado",
    receivedCents: 400_000_000,
    count: 3400,
  },
  { method: "debito", label: "Cartão de débito", receivedCents: 300_000_000, count: 3100 },
  { method: "ted", label: "Transferência bancária (TED)", receivedCents: 240_000_000, count: 2800 },
  {
    method: "dinheiro",
    label: "Dinheiro em espécie na secretaria",
    receivedCents: 200_000_000,
    count: 2500,
  },
  { method: "cheque", label: "Cheque", receivedCents: 171_428_571, count: 2200 },
  {
    method: "automatico",
    label: "Débito automático em conta corrente",
    receivedCents: 150_000_000,
    count: 1900,
  },
];

const LAB_YEAR = 2027;

// The charts read only the year, the methods and the ageing; the totals stay at zero.
const finance = (sparse: boolean): Analytics => ({
  year: LAB_YEAR,
  asOf: "2027-06-15",
  months: [],
  methods: sparse ? [] : METHODS,
  aging: sparse ? AGING.map((row) => ({ ...row, balanceCents: 0, count: 0 })) : AGING,
  receivedCents: 0,
  expectedCents: 0,
  overdueCents: 0,
  overduePayers: 0,
  maturedCents: 0,
  settledMaturedCents: 0,
});

function Card({
  id,
  size,
  period = semester.period,
  children,
}: {
  id: AnalyticsCardId;
  size: CardSize;
  period?: string;
  children: ReactNode;
}): ReactElement {
  return (
    <div className={styles.slot} data-span={size === "wide" ? 2 : 1}>
      <CardFrame card={cardMeta(id)!} period={period}>
        {children}
      </CardFrame>
    </div>
  );
}

function Board({ scenario }: { scenario: Scenario }): ReactElement {
  const sparse = scenario === "esparso";
  if (scenario === "estados")
    return (
      <div className={styles.grid}>
        <Card id="pedagogico.indicadores" size="normal">
          <CardLoading />
        </Card>
        <Card id="financeiro.posicao" size="normal">
          <CardFailed retry={() => {}} />
        </Card>
      </div>
    );
  return (
    <div className={styles.grid}>
      <Card id="pedagogico.indicadores" size="wide">
        <IndicatorsView groups={groups(sparse)} semester={semester.period} />
      </Card>
      <Card id="pedagogico.permanencia" size="normal">
        <RetentionView row={sparse ? undefined : retention} semester={semester} />
      </Card>
      <Card id="pedagogico.espera" size="normal">
        <DemandView rows={sparse ? [] : demand} semester={semester.period} size="normal" />
      </Card>
      <Card id="pedagogico.composicao" size="wide">
        <CompositionView groups={groups(sparse)} semester={semester.period} />
      </Card>
      <Card id="pedagogico.espera" size="wide">
        <DemandView rows={sparse ? [] : demand} semester={semester.period} size="wide" />
      </Card>
      <Card id="financeiro.posicao" period={copyPt.analyticsAsOfToday} size="normal">
        <PositionView data={sparse ? NOTHING : SNAPSHOT} />
      </Card>
      <Card id="financeiro.parcelas" period={copyPt.analyticsAsOfToday} size="normal">
        <OverdueView rows={sparse ? [] : OVERDUE.slice(0, NORMAL_ROWS)} />
      </Card>
      <Card id="financeiro.parcelas" period={copyPt.analyticsAsOfToday} size="wide">
        <OverdueView rows={sparse ? [] : OVERDUE} />
      </Card>
      <div className={styles.slot}>
        <AgingChart data={finance(sparse)} />
      </div>
      <div className={styles.slot}>
        <PaymentMethodsChart data={finance(sparse)} />
      </div>
    </div>
  );
}

export function VolumeLab(): ReactElement {
  const search = useSearchParams();
  const requested = search.get("cenario");
  const scenario: Scenario =
    requested === "esparso" || requested === "estados" ? requested : "denso";
  return (
    <div className="mx-auto grid w-full max-w-[82rem] grid-cols-[minmax(0,1fr)] gap-4 p-4 sm:p-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-(length:--lz-text-page-title) text-heading">
            {copyPt.analyticsLabTitle}
          </h1>
          <p className="text-caption text-muted-foreground">{copyPt.analyticsLabDescription}</p>
        </div>
        <div className="max-w-full overflow-x-auto">
          <SegmentedControl
            aria-label={copyPt.analyticsLabScenario}
            size="sm"
            value={scenario}
            onValueChange={(value) => {
              const url = new URL(globalThis.location.href);
              url.searchParams.set("cenario", String(value));
              globalThis.history.replaceState(null, "", url);
            }}
          >
            {(Object.keys(SCENARIOS) as Scenario[]).map((key) => (
              <SegmentedControlItem key={key} value={key}>
                {SCENARIOS[key]}
              </SegmentedControlItem>
            ))}
          </SegmentedControl>
        </div>
      </header>
      <div className={styles.board}>
        <Board scenario={scenario} />
      </div>
    </div>
  );
}
