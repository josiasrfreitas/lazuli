"use client";
import { useEffect, useId, useRef, useState, type ReactElement } from "react";
import { ChevronDown, MessageSquareWarning, Stethoscope } from "lucide-react";
import { Badge, Button, Input, SegmentedControl, SegmentedControlItem } from "@lazuli/ui";
import motion from "~/features/catalog-blocks/motion.module.css";
import { formatDateOnlyBR } from "~/lib/format";
import { formatMessage } from "../../i18n/format-message";
import copyPt from "../../i18n/pt";
import { DeskIntervention } from "./desk-intervention";
import { DeskOccurrence } from "./desk-occurrence";
import {
  filterRecords,
  isSelected,
  type FollowUpFilter,
  type FollowUpRecord,
} from "./follow-up-records";
import { CATEGORY, OCCURRENCE_STATUS } from "./shared";
import type { FollowUpSelection, SelectFollowUp } from "./student-navigation";
import styles from "./follow-up-panel.module.css";

const VISIBLE = 4;
const FILTERS: { id: FollowUpFilter; label: string }[] = [
  { id: "all", label: copyPt.all },
  { id: "open", label: copyPt.openIncidentsFilter },
  { id: "intervention", label: copyPt.interventions },
];
const STATUS_VARIANT = { OPEN: "warning", FOLLOWING_UP: "info", CLOSED: "neutral" } as const;

type Props = {
  records: FollowUpRecord[];
  studentId: string;
  selection: FollowUpSelection | null;
  select: SelectFollowUp;
  clear: () => void;
  readOnly: boolean;
};

export function FollowUpList(props: Props): ReactElement {
  const { records, selection, clear } = props;
  const [filter, setFilter] = useState<FollowUpFilter>("all");
  const [search, setSearch] = useState("");
  const [all, setAll] = useState(false);
  const rows = filterRecords(records, { filter, search });
  const selectedAt = rows.findIndex((record) => isSelected(record, selection));
  const expanded = all || selectedAt >= VISIBLE;
  // A related record or a link may point past the current filter: the list follows it.
  if (selectedAt === -1 && records.some((record) => isSelected(record, selection))) {
    setFilter("all");
    setSearch("");
  }
  return (
    <div className={styles.followBody}>
      <div className={styles.listTools}>
        <Filter
          value={filter}
          onChange={(next) => {
            clear();
            setFilter(next);
          }}
        />
        {records.length > VISIBLE && (
          <Search
            value={search}
            onChange={(next) => {
              clear();
              setSearch(next);
            }}
          />
        )}
      </div>
      {rows.length === 0 ? (
        <p className={styles.nothing} role="status">
          {copyPt.noRecordFound}
        </p>
      ) : (
        <ul key={filter} className={`${styles.entries} ${motion.stagger}`}>
          {rows.slice(0, expanded ? undefined : VISIBLE).map((record) => (
            <Entry key={`${record.kind}:${record.id}`} record={record} {...props} />
          ))}
        </ul>
      )}
      {rows.length > VISIBLE && (
        <More
          total={rows.length}
          expanded={expanded}
          toggle={() => {
            if (expanded) clear();
            setAll(!expanded);
          }}
        />
      )}
    </div>
  );
}

function Filter({
  value,
  onChange,
}: {
  value: FollowUpFilter;
  onChange: (value: FollowUpFilter) => void;
}): ReactElement {
  return (
    <SegmentedControl
      size="sm"
      aria-label={copyPt.show}
      value={value}
      onValueChange={(id) => {
        const next = FILTERS.find((item) => item.id === id);
        if (next) onChange(next.id);
      }}
    >
      {FILTERS.map((item) => (
        <SegmentedControlItem key={item.id} value={item.id}>
          {item.label}
        </SegmentedControlItem>
      ))}
    </SegmentedControl>
  );
}

function Search({
  value,
  onChange,
}: {
  value: string;
  onChange: (value: string) => void;
}): ReactElement {
  return (
    <div className={styles.search}>
      <Input
        size="sm"
        name="follow-up-search"
        aria-label={copyPt.searchInFollowUp}
        placeholder={copyPt.searchInFollowUp}
        autoComplete="off"
        maxLength={160}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
    </div>
  );
}

function More({
  total,
  expanded,
  toggle,
}: {
  total: number;
  expanded: boolean;
  toggle: () => void;
}): ReactElement {
  return (
    <Button size="inline" variant="text" aria-expanded={expanded} onClick={toggle}>
      {expanded ? copyPt.showFewerRecords : formatMessage(copyPt.formatShowAllRecords, total)}
    </Button>
  );
}

/** One record, opened in place: no second column that stays empty. */
function Entry({
  record,
  selection,
  select,
  clear,
  ...detail
}: Props & { record: FollowUpRecord }): ReactElement {
  const open = isSelected(record, selection);
  const [opened, setOpened] = useState(open);
  if (open && !opened) setOpened(true);
  const item = useRef<HTMLLIElement>(null);
  useEffect(() => {
    if (open) item.current?.scrollIntoView({ block: "nearest" });
  }, [open]);
  const panelId = useId();
  const Icon = record.kind === "occurrence" ? MessageSquareWarning : Stethoscope;
  return (
    <li ref={item} className={styles.entry}>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => (open ? clear() : select({ kind: record.kind, id: record.id }))}
      >
        <Icon aria-hidden="true" />
        <span>
          <strong>{record.title}</strong>
          <small>
            {record.kind === "occurrence" ? CATEGORY[record.category] : copyPt.intervention} ·{" "}
            {formatDateOnlyBR(record.date)} · {record.author}
          </small>
        </span>
        {record.kind === "occurrence" && (
          <Badge variant={STATUS_VARIANT[record.status]}>{OCCURRENCE_STATUS[record.status]}</Badge>
        )}
        <ChevronDown aria-hidden="true" className={motion.chevron} />
      </button>
      <div id={panelId} className={motion.expand} data-open={open} inert={!open}>
        <div>
          {opened && (
            <div className={styles.entryBody}>
              <RecordDetail selection={record} select={select} {...detail} />
            </div>
          )}
        </div>
      </div>
    </li>
  );
}

export function RecordDetail({
  selection,
  studentId,
  select,
  readOnly,
}: {
  selection: FollowUpSelection;
  studentId: string;
  select: SelectFollowUp;
  readOnly: boolean;
}): ReactElement {
  const Detail = selection.kind === "occurrence" ? DeskOccurrence : DeskIntervention;
  return <Detail id={selection.id} studentId={studentId} select={select} readOnly={readOnly} />;
}
