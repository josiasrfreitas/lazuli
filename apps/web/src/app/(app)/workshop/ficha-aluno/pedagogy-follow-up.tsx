"use client";
import { useId, useState, type ReactElement } from "react";
import { ChevronDown, ClipboardPlus, MessageSquareWarning, Stethoscope } from "lucide-react";
import { Badge, Button, SegmentedControl, SegmentedControlItem } from "@lazuli/ui";
import motion from "~/features/catalog-blocks/motion.module.css";
import { followUpSummary, type FollowUpEntry } from "./pedagogy-model";
import styles from "./pedagogy.module.css";

export type FollowUpActions = { onOccurrence: () => void; onIntervention: () => void };
const VISIBLE = 4;

export function summaryLine(entries: FollowUpEntry[]): string {
  const { open, occurrences, interventions, latest } = followUpSummary(entries);
  if (!latest) return "Nenhuma ocorrência registrada";
  const opened = open === 0 ? "Nenhuma em aberto" : `${open} em aberto de ${occurrences}`;
  const care = interventions === 1 ? "1 intervenção" : `${interventions} intervenções`;
  return `${opened} · ${care} · última há ${latest.daysAgo} dias: ${latest.title}`;
}

/** Without an occurrence the second button explains itself instead of failing later. */
export function FollowUpButtons({
  entries,
  onOccurrence,
  onIntervention,
}: FollowUpActions & { entries: FollowUpEntry[] }): ReactElement {
  const reasonId = useId();
  const blocked = entries.every((entry) => entry.kind !== "occurrence");
  return (
    <div className={styles.followButtons}>
      {blocked && (
        <p id={reasonId} className={styles.reason}>
          Intervenção só depois da primeira ocorrência
        </p>
      )}
      <Button
        size="sm"
        variant="ghost"
        aria-disabled={blocked || undefined}
        aria-describedby={blocked ? reasonId : undefined}
        className={blocked ? styles.blocked : undefined}
        onClick={() => !blocked && onIntervention()}
      >
        <Stethoscope aria-hidden="true" /> Registrar intervenção
      </Button>
      <Button size="sm" variant="secondary" onClick={onOccurrence}>
        <ClipboardPlus aria-hidden="true" /> Registrar ocorrência
      </Button>
    </div>
  );
}

/** Full-width section: closed it answers "is there anything open?", opened it lists and filters. */
export function FollowUpSection({
  entries,
  open,
  onToggle,
  ...actions
}: FollowUpActions & {
  entries: FollowUpEntry[];
  open: boolean;
  onToggle: (open: boolean) => void;
}): ReactElement {
  const panelId = useId();
  const empty = entries.length === 0;
  return (
    <section id="acompanhamento" className={styles.follow} aria-labelledby={`${panelId}-title`}>
      <div className={styles.followHeader}>
        <button
          type="button"
          className={styles.followToggle}
          aria-expanded={empty ? undefined : open}
          aria-controls={empty ? undefined : panelId}
          disabled={empty}
          onClick={() => onToggle(!open)}
        >
          <MessageSquareWarning aria-hidden="true" />
          <span>
            <strong id={`${panelId}-title`}>Acompanhamento pedagógico</strong>
            <small>{summaryLine(entries)}</small>
          </span>
          {!empty && <ChevronDown aria-hidden="true" className={motion.chevron} />}
        </button>
        <FollowUpButtons entries={entries} {...actions} />
      </div>
      {!empty && (
        <div id={panelId} className={motion.expand} data-open={open} inert={!open}>
          <div>
            <div className={styles.followBody}>
              <FollowUpList entries={entries} />
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

type Filter = "all" | "open" | "intervention";
const FILTERS: { id: Filter; label: string }[] = [
  { id: "all", label: "Tudo" },
  { id: "open", label: "Em aberto" },
  { id: "intervention", label: "Intervenções" },
];

export function FollowUpList({ entries }: { entries: FollowUpEntry[] }): ReactElement {
  const [filter, setFilter] = useState<Filter>("all");
  const [all, setAll] = useState(false);
  const rows = entries.filter((entry) => {
    if (filter === "open") return entry.kind === "occurrence" && entry.status !== "Encerrada";
    return filter === "all" || entry.kind === filter;
  });
  return (
    <>
      <SegmentedControl
        size="sm"
        aria-label="Mostrar"
        value={filter}
        onValueChange={(value) => {
          const next = FILTERS.find((item) => item.id === value);
          if (next) setFilter(next.id);
        }}
      >
        {FILTERS.map((item) => (
          <SegmentedControlItem key={item.id} value={item.id}>
            {item.label}
          </SegmentedControlItem>
        ))}
      </SegmentedControl>
      <ul key={filter} className={`${styles.entries} ${motion.stagger}`}>
        {rows.slice(0, all ? undefined : VISIBLE).map((entry) => (
          <Entry key={entry.id} entry={entry} />
        ))}
      </ul>
      {rows.length > VISIBLE && (
        <Button size="inline" variant="text" aria-expanded={all} onClick={() => setAll(!all)}>
          {all ? "Mostrar menos" : `Mostrar os ${rows.length} registros`}
        </Button>
      )}
    </>
  );
}

const STATUS_VARIANT = {
  Aberta: "warning",
  "Em acompanhamento": "info",
  Encerrada: "neutral",
} as const;

/** One record, opened in place: no second column that stays empty. */
export function Entry({ entry }: { entry: FollowUpEntry }): ReactElement {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const Icon = entry.kind === "occurrence" ? MessageSquareWarning : Stethoscope;
  return (
    <li className={styles.entry}>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen(!open)}
      >
        <Icon aria-hidden="true" />
        <span>
          <strong>{entry.title}</strong>
          <small>
            {entry.kind === "intervention" ? "Intervenção" : entry.category} · {entry.date} ·{" "}
            {entry.author}
          </small>
        </span>
        {entry.status && <Badge variant={STATUS_VARIANT[entry.status]}>{entry.status}</Badge>}
        <ChevronDown aria-hidden="true" className={motion.chevron} />
      </button>
      <div id={panelId} className={motion.expand} data-open={open} inert={!open}>
        <div>
          <div className={styles.entryBody}>
            <p>{entry.detail}</p>
            {entry.answers && <p>Responde à ocorrência: {entry.answers}</p>}
            <Button size="sm" variant="ghost">
              {entry.kind === "occurrence" ? "Abrir ocorrência" : "Registrar evolução"}
            </Button>
          </div>
        </div>
      </div>
    </li>
  );
}
