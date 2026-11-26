import type { ReactElement, ReactNode } from "react";
import { useState } from "react";
import { normalizeSearch } from "@lazuli/domain";
import { Button, Checkbox, Input, Popover, PopoverContent, PopoverTrigger } from "@lazuli/ui";
import { ChevronDown } from "lucide-react";
import { formatDateOnlyBR } from "~/lib/format";
import { QueryNotice } from "../finance-analytics/query-notice";
import { ChartLayout } from "./controls";
import { Dropdown } from "./dropdown";
import { groupLabels, percentage, rate, periodLabel, type Group, type Period } from "./model";
import {
  ageLabels,
  useRetentionData,
  type AgeBand,
  type RetentionData,
  type QueryState,
  type Option,
  type Series,
} from "./retention-data";
import { Card, Columns, Composition, Departure } from "./retention-panels";
import { History } from "./retention-history";
import { type Scenario, scenarios } from "./retention-demo";
import styles from "./pedagogical.module.css";

function Teachers({
  options,
  selected,
  change,
  status,
}: {
  options: Option[];
  selected: string[];
  change: (ids: string[]) => void;
  status: ReactNode;
}): ReactElement {
  const [search, setSearch] = useState("");
  const names = options
    .filter((option) => selected.includes(option.id))
    .map((option) => option.label);
  const matches = options.filter((option) =>
    normalizeSearch(option.label).includes(normalizeSearch(search)),
  );
  return (
    <div className={styles.field}>
      <span>Professor</span>
      <Popover
        onOpenChange={(open) => {
          if (!open) setSearch("");
        }}
      >
        <PopoverTrigger
          render={<Button size="sm" variant="secondary" />}
          aria-label={`Professor · ${names.join(", ") || "Todos"}`}
        >
          {names.length > 2 ? `${names.length} selecionados` : names.join(", ") || "Todos"}
          <ChevronDown aria-hidden="true" />
        </PopoverTrigger>
        <PopoverContent size="md" align="start" aria-label="Filtrar professores">
          <Input
            aria-label="Buscar professor"
            placeholder="Buscar professor"
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
          {status ?? (
            <div className={styles.teacherList}>
              {matches.map((option) => (
                <label key={option.id}>
                  <Checkbox
                    checked={selected.includes(option.id)}
                    onCheckedChange={(checked) =>
                      change(
                        checked
                          ? [...selected, option.id]
                          : selected.filter((id) => id !== option.id),
                      )
                    }
                  />
                  {option.label}
                </label>
              ))}
              {matches.length === 0 && <p>Nenhum professor encontrado.</p>}
            </div>
          )}
          {selected.length > 0 && (
            <Button variant="text" size="sm" onClick={() => change([])}>
              Limpar seleção
            </Button>
          )}
        </PopoverContent>
      </Popover>
    </div>
  );
}

type RetentionProps = {
  period: Period;
  periods: Period[];
  today: string;
  demo: boolean;
  scenario: Scenario;
  select: (id: string) => void;
  expanded: boolean;
};

export function RetentionSection({
  period,
  periods,
  today,
  demo,
  scenario,
  select,
  expanded,
}: RetentionProps): ReactElement {
  const comparison = demo && scenario === "compare";
  const [group, setGroup] = useState<Group>(comparison ? "teacher" : "school");
  const [teacherIds, setTeacherIds] = useState<string[]>(comparison ? ["Bia", "João"] : []);
  const [age, setAge] = useState<AgeBand | "all">(comparison ? "12 a 17 anos" : "all");
  const [through, setThrough] = useState(today);
  const cutoff = through || today;
  const data = useRetentionData({
    filters: { group, teacherIds, age },
    period,
    periods,
    today,
    cutoff,
    demo,
    scenario,
  });
  const grouped = group !== "school";
  return (
    <>
      <div className={styles.controls}>
        <Dropdown label="Agrupar por" value={group} options={groupLabels} change={setGroup} />
        <Teachers
          options={data.teachers}
          selected={teacherIds}
          change={setTeacherIds}
          status={
            !demo && !data.teachersQuery.data ? (
              <QueryNotice
                failed={data.teachersQuery.isError}
                retry={() => void data.teachersQuery.refetch()}
              />
            ) : null
          }
        />
        <Dropdown label="Faixa etária" value={age} options={ageLabels} change={setAge} />
        {demo && <small className={styles.demoCaption}>Demonstração · {scenarios[scenario]}</small>}
      </div>
      <div className={styles.retention} data-grouped={grouped}>
        <ChartLayout chartIndex={2}>
          <DepartureCard period={period} data={data} grouped={grouped} />
          <CompositionCard period={period} data={data} grouped={grouped} />
          <HistoryCard period={period} data={data} grouped={grouped} select={select} />
          <RenewalCard
            period={period}
            data={data}
            grouped={grouped}
            select={select}
            today={today}
            through={through}
            setThrough={setThrough}
          />
          <DetailCard
            key={String(expanded)}
            expanded={expanded}
            cutoff={cutoff}
            data={data}
            grouped={grouped}
            select={select}
          />
        </ChartLayout>
      </div>
    </>
  );
}

type CardProps = { period: Period; data: RetentionData; grouped: boolean };
type SelectTurn = { select: (id: string) => void };

function waiting(query: QueryState): ReactElement {
  return (
    <div className={styles.waiting}>
      <QueryNotice failed={query.isError} retry={query.refetch} />
    </div>
  );
}
function DepartureCard({ period, data, grouped }: CardProps): ReactElement {
  return (
    <Card
      lead
      title="Saídas da escola"
      help={`Alunos que terminaram ${period.previous} e tiveram saída registrada em ${period.period}. A taxa divide essas saídas pela base de ${period.previous}. Transferências internas preservam a permanência.`}
    >
      {data.current ? (
        <Columns series={data.current} grouped={grouped}>
          {(item) => (
            <Departure
              item={item}
              hasHistory={data.hasHistory}
              historyFailed={data.historyQuery.isError}
            />
          )}
        </Columns>
      ) : (
        waiting(data.currentQuery)
      )}
    </Card>
  );
}
function CompositionCard({ period, data, grouped }: CardProps): ReactElement {
  return (
    <Card
      title="Quem permaneceu e quem chegou"
      help={`A base reúne quem terminou ${period.previous}. A permanência conta quem continuou na escola em ${period.period}, inclusive após mudar de turma. Novos alunos e desfechos sem confirmação aparecem à parte.`}
    >
      {data.current ? (
        <Columns series={data.current} grouped={grouped}>
          {(item) => <Composition row={item.current} />}
        </Columns>
      ) : (
        waiting(data.currentQuery)
      )}
    </Card>
  );
}
const RATE_STEP = 5;
function HistoryCard({ period, data, grouped, select }: CardProps & SelectTurn): ReactElement {
  const { current } = data;
  const historicalRows = (current ?? []).flatMap((item) => item.history);
  const maxRate = Math.max(
    RATE_STEP,
    ...historicalRows.map(
      (row) => RATE_STEP * Math.ceil((rate(row.exited, row.base) ?? 0) / RATE_STEP),
    ),
  );
  const maxExits = Math.max(1, ...historicalRows.map((row) => row.exited));
  return (
    <Card
      title="Saídas por período"
      help="Em cada virada, as barras contam saídas registradas de alunos do semestre anterior. A linha divide as saídas pela base desse semestre. A variação compara a taxa à da virada imediatamente anterior."
    >
      {data.hasHistory && current ? (
        <Columns series={current} grouped={grouped}>
          {(item) => (
            <History
              rows={item.history}
              selected={period.id}
              select={select}
              maximum={maxExits}
              rateMaximum={maxRate}
            />
          )}
        </Columns>
      ) : (
        waiting(data.historyQuery)
      )}
    </Card>
  );
}
function RenewalCard({
  period,
  data,
  grouped,
  select,
  today,
  through,
  setThrough,
}: CardProps &
  SelectTurn & {
    today: string;
    through: string;
    setThrough: (value: string) => void;
  }): ReactElement {
  const cutoff = through || today;
  const cutoffSource = cutoff === today ? data.historyQuery : data.cutoffQuery;
  const { renewalSeries } = data;
  return (
    <Card
      title="Quem renovou o contrato"
      help={`A base conta uma vez cada aluno com contrato vencendo em ${period.period} até o corte. Uma renovação vinculada e registrada até a data escolhida conta para o semestre do vencimento original.`}
    >
      <label className={styles.field}>
        Renovações até
        <input
          type="date"
          max={today}
          value={through}
          onChange={(event) => {
            if (event.target.validity.valid) setThrough(event.target.value);
          }}
        />
      </label>
      {renewalSeries ? (
        <Columns series={renewalSeries} grouped={grouped}>
          {(item) => (
            <>
              <div className={styles.renewed}>
                <strong>{percentage(item.current.renewed, item.current.due)}</strong>
              </div>
              <p>
                {item.current.due
                  ? `${item.current.renewed} de ${item.current.due} alunos com contrato vencendo em ${period.period} renovaram até ${formatDateOnlyBR(cutoff)}.`
                  : `0 alunos com contrato vencendo em ${period.period} até ${formatDateOnlyBR(cutoff)}.`}
              </p>
              {data.hasRenewalHistory ? (
                <History
                  rows={item.history}
                  selected={period.id}
                  select={select}
                  maximum={100}
                  renewal
                />
              ) : (
                waiting(cutoffSource)
              )}
            </>
          )}
        </Columns>
      ) : (
        waiting(cutoffSource)
      )}
    </Card>
  );
}
function DetailCard({
  data,
  grouped,
  select,
  expanded,
  cutoff,
}: Omit<CardProps, "period"> & SelectTurn & { expanded: boolean; cutoff: string }): ReactElement {
  const { current, renewalSeries } = data;
  return (
    <details className={styles.detail} open={expanded}>
      <summary>Conferir bases e critérios</summary>
      <p>
        O professor é o titular no fim do semestre de destino ou hoje, se o semestre continua. Para
        quem saiu, vale a última turma. Um aluno com turmas simultâneas pode aparecer em dois
        professores. Na base da escola, cada aluno conta uma vez. A idade é a da abertura do
        semestre de destino.
      </p>
      <p>
        Sem matrícula no destino, contrato vigente ou saída registrada, a permanência fica sem
        confirmação. O vencimento de contrato por si só mantém o desfecho em aberto.
      </p>
      <p>
        O destaque de alta compara viradas com ao menos dez alunos e desfechos confirmados nas duas
        bases. A taxa precisa superar as anteriores e a alta precisa exceder o peso de um aluno em
        cada base. Esses critérios visuais estão em revisão pela coordenação.
      </p>
      {data.hasHistory && current ? (
        <Columns series={current} grouped={grouped}>
          {(item) => (
            <Detail
              item={item}
              renewals={renewalSeries?.find((series) => series.groupId === item.groupId)}
              cutoff={cutoff}
              select={select}
            />
          )}
        </Columns>
      ) : (
        waiting(data.historyQuery)
      )}
    </details>
  );
}
function Detail({
  item,
  renewals,
  cutoff,
  select,
}: {
  item: Series;
  renewals: Series | undefined;
  cutoff: string;
  select: (id: string) => void;
}): ReactElement {
  const byPeriod = new Map(renewals?.history.map((term) => [term.id, term]));
  const row = item.current;
  return (
    <>
      <p>
        {row.terminated} por rescisão contratual · {row.exited - row.terminated} outras saídas
        registradas.
        {row.exited > 0 &&
          ` Motivo não informado em ${row.exited} ${row.exited === 1 ? "saída" : "saídas"}.`}
      </p>
      <div className={styles.tableWrap}>
        <table>
          <caption>Valores por virada</caption>
          <thead>
            <tr>
              <th>Virada</th>
              <th>Base</th>
              <th>Saídas</th>
              <th>Permaneceram</th>
              <th>Sem confirmação</th>
              <th>Renovaram / venceram até {formatDateOnlyBR(cutoff)}</th>
            </tr>
          </thead>
          <tbody>
            {item.history.map((term) => (
              <tr key={term.id}>
                <th>
                  <button onClick={() => select(term.id)}>{periodLabel(term)}</button>
                </th>
                <td>{term.base}</td>
                <td>{term.exited}</td>
                <td>{term.base - term.exited - term.pending}</td>
                <td>{term.pending}</td>
                <td>
                  {byPeriod.has(term.id)
                    ? `${byPeriod.get(term.id)?.renewed} / ${byPeriod.get(term.id)?.due}`
                    : "Indisponível"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
