import { useState, type ReactElement, type ReactNode } from "react";

import { ChevronDown } from "lucide-react";

import {
  Badge,
  Button,
  Checkbox,
  cn,
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@lazuli/ui";

import { formatMessage } from "../../i18n/format-message";
import copyPt from "../../i18n/pt";
import {
  dayMonth,
  entryNote,
  exitReason,
  fullDate,
  gapsNote,
  groupOf,
  mayConfirm,
  roomSchedule,
  roomTitle,
  seatKind,
  type Person,
  type Room,
  type Seat,
} from "./model";
import { SeatFace } from "./seat";

const CHUNK = 40;
const plain = (text: string): string =>
  text
    .normalize("NFD")
    .replaceAll(/\p{Diacritic}/gu, "")
    .toLowerCase();

/** Who a review is about, sorted by what the server says of each person. */
export type Sections = {
  ready: Seat[];
  already: Seat[];
  fresh: Seat[];
  leaving: Seat[];
  finishing: Seat[];
  out: Seat[];
};

const placed = (seat: Seat): boolean => seat.person.roomId !== null;

export function sectionsOf(people: readonly Person[]): Sections {
  const seats = people.map((person) => ({ person, kind: seatKind(person) }));
  const stay = seats.filter((seat) => groupOf(seat) === "stay");
  return {
    ready: stay.filter(
      (seat) => (seat.kind === "stays" || seat.kind === "unknown") && placed(seat),
    ),
    already: stay.filter((seat) => seat.kind === "confirmed"),
    fresh: seats.filter((seat) => groupOf(seat) === "new"),
    leaving: seats.filter((seat) => groupOf(seat) === "leave"),
    finishing: seats.filter((seat) => groupOf(seat) === "finish"),
    out: stay.filter(
      (seat) => seat.kind === "risk" || (seat.kind !== "confirmed" && !placed(seat)),
    ),
  };
}

type Line = { seat: Seat; detail: string; end?: ReactNode };

/** People by parts, so seven hundred open as fast as ten. */
function People({ lines }: { lines: Line[] }): ReactElement {
  const [shown, setShown] = useState(CHUNK);
  return (
    <>
      <ul className="grid sm:grid-cols-2 sm:gap-x-8">
        {lines.slice(0, shown).map(({ seat, detail, end }) => (
          <li key={seat.person.id} className="lz-arrive flex h-12 items-center gap-3">
            <SeatFace seat={seat} />
            <span className="grid min-w-0 flex-1">
              <span className="truncate text-control">{seat.person.name}</span>
              {detail && (
                <span className="truncate text-caption text-muted-foreground">{detail}</span>
              )}
            </span>
            {end}
          </li>
        ))}
      </ul>
      {lines.length > shown && (
        <Button
          className="my-2"
          onClick={() => setShown(shown + CHUNK)}
          size="sm"
          variant="secondary"
        >
          {formatMessage(copyPt.renewalMore, Math.min(CHUNK, lines.length - shown))}
        </Button>
      )}
    </>
  );
}

function Fold({
  title,
  amount,
  aside,
  open,
  inner = false,
  start,
  children,
}: {
  title: ReactNode;
  amount: number;
  aside?: ReactNode;
  open: boolean;
  inner?: boolean;
  start?: ReactNode;
  children: ReactNode;
}): ReactElement | null {
  const [starts] = useState(open);
  if (amount === 0) return null;
  return (
    <Collapsible
      className={cn(!inner && "border-b border-border-subtle last:border-0")}
      defaultOpen={starts}
    >
      <div className="flex items-center gap-3">
        {start}
        <CollapsibleTrigger
          className={cn(
            "group/fold flex min-w-0 flex-1 items-center gap-3 rounded-sm text-left outline-none focus-visible:shadow-focus",
            inner ? "h-11 text-control" : "h-14 text-h3 font-semibold",
          )}
        >
          <span className="truncate">{title}</span>
          <span
            key={amount}
            className="lz-arrive text-control font-normal tabular-nums text-muted-foreground"
          >
            {amount}
          </span>
          {aside}
          <ChevronDown
            aria-hidden="true"
            className="ml-auto size-4 text-icon transition-transform duration-base group-data-panel-open/fold:rotate-180 motion-reduce:transition-none"
          />
        </CollapsibleTrigger>
      </div>
      <CollapsibleContent className="pb-3" motion="fade">
        {children}
      </CollapsibleContent>
    </Collapsible>
  );
}

const toggled = (
  set: ReadonlySet<string>,
  { ids, on }: { ids: string[]; on: boolean },
): Set<string> => {
  const next = new Set(set);
  for (const id of ids) {
    if (on) next.add(id);
    else next.delete(id);
  }
  return next;
};

export type Choice = {
  /** Who the team took out of a confirmation, and who it put in from the ones left out. */
  removed: ReadonlySet<string>;
  setRemoved: (ids: ReadonlySet<string>) => void;
  added: ReadonlySet<string>;
  setAdded: (ids: ReadonlySet<string>) => void;
};

type Props = Choice & {
  sections: Sections;
  rooms: readonly Room[];
  query: string;
  editable: boolean;
};

function ReadyRooms({
  sections,
  rooms,
  query,
  editable,
  removed,
  setRemoved,
}: Props): ReactElement {
  const alone = new Set(sections.ready.map((seat) => seat.person.roomId)).size === 1;
  return (
    <>
      {rooms.map((room) => {
        const seats = sections.ready.filter((seat) => seat.person.roomId === room.id);
        const ids = seats.map((seat) => seat.person.id);
        const kept = ids.filter((id) => !removed.has(id)).length;
        const name = `${roomTitle(room)}, ${roomSchedule(room)}`;
        return (
          <Fold
            key={`${room.id}-${query}`}
            amount={editable ? kept : seats.length}
            inner
            open={query !== "" || alone}
            start={
              editable && seats.length > 0 ? (
                <Checkbox
                  aria-label={formatMessage(copyPt.renewalConfirmPerson, name)}
                  checked={kept === ids.length}
                  indeterminate={kept > 0 && kept < ids.length}
                  onCheckedChange={(on) => setRemoved(toggled(removed, { ids, on: !on }))}
                />
              ) : undefined
            }
            title={
              <>
                {roomTitle(room)}{" "}
                <span className="text-caption text-muted-foreground">{roomSchedule(room)}</span>
              </>
            }
          >
            <People
              lines={seats.map((seat) => ({
                seat,
                detail: gapsNote(seat.person),
                end: editable ? (
                  <Checkbox
                    aria-label={formatMessage(copyPt.renewalConfirmPerson, seat.person.name)}
                    checked={!removed.has(seat.person.id)}
                    onCheckedChange={(on) =>
                      setRemoved(toggled(removed, { ids: [seat.person.id], on: !on }))
                    }
                  />
                ) : undefined,
              }))}
            />
          </Fold>
        );
      })}
    </>
  );
}

const outDetail = ({ person }: Seat): string => {
  if (person.roomId === null) return person.stageId ? copyPt.noClass : copyPt.stageTbd;
  return person.hold.join(", ");
};

const line = (seat: Seat, detail: string): Line => ({ seat, detail });
const DAY = 10;
const confirmedLine = (seat: Seat): Line => {
  const { confirmation } = seat.person;
  if (!confirmation) return line(seat, "");
  const day = new Date(confirmation.at).toISOString().slice(0, DAY);
  return line(seat, `${confirmation.by}, ${dayMonth(day)}`);
};
const leavingLine = (seat: Seat): Line => {
  const { exit } = seat.person;
  return {
    seat,
    detail: [exit ? exitReason(exit) : "", exit?.lastDay ? fullDate(exit.lastDay) : ""]
      .filter(Boolean)
      .join(", "),
    end: !exit?.signed && <Badge variant="warning">{copyPt.renewalNoAgreement}</Badge>,
  };
};
const finishingLine = (seat: Seat): Line =>
  line(
    seat,
    seat.kind === "finishing" ? copyPt.renewalFinishingOpen : copyPt.renewalFinishesCourse,
  );

function Counted({
  amount,
  text,
  tone,
}: {
  amount: number;
  text: string;
  tone: "info" | "warning";
}): ReactElement | null {
  return amount > 0 ? <Badge variant={tone}>{formatMessage(text, amount)}</Badge> : null;
}

type Found = Sections & { searching: boolean };

function found(sections: Sections, query: string): Found {
  const wanted = plain(query.trim());
  const pick = (seats: Seat[]): Seat[] =>
    wanted ? seats.filter((seat) => plain(seat.person.name).includes(wanted)) : seats;
  return {
    ready: pick(sections.ready),
    already: pick(sections.already),
    fresh: pick(sections.fresh),
    leaving: pick(sections.leaving),
    finishing: pick(sections.finishing),
    out: pick(sections.out),
    searching: wanted !== "",
  };
}

/** Who can be confirmed now, by room, and who already was. */
function StayParts({ props, shown }: { props: Props; shown: Found }): ReactElement {
  const { editable, removed } = props;
  const { ready, already, searching } = shown;
  const known = ready.filter((seat) => seat.person.gaps.length === 0);
  const assumed = ready.filter((seat) => seat.person.gaps.length > 0);
  const kept = (seats: Seat[]): number =>
    editable ? seats.filter((seat) => !removed.has(seat.person.id)).length : seats.length;
  const open = searching || new Set(ready.map((seat) => seat.person.roomId)).size === 1;
  return (
    <>
      <Fold
        amount={kept(known)}
        open={open}
        title={editable ? copyPt.renewalConfirmNow : copyPt.toConfirm}
      >
        <ReadyRooms {...props} sections={{ ...props.sections, ready: known }} />
      </Fold>
      <Fold
        amount={kept(assumed)}
        open={open}
        title={editable ? copyPt.renewalConfirmLacking : copyPt.renewalToConfirmLacking}
      >
        <ReadyRooms {...props} sections={{ ...props.sections, ready: assumed }} />
      </Fold>
      <Fold amount={already.length} open={searching} title={copyPt.renewalAlreadyConfirmed}>
        <People lines={already.map((seat) => confirmedLine(seat))} />
      </Fold>
    </>
  );
}

/** Who arrives, leaves or finishes: told, not decided here. */
function ChangeParts({ shown }: { shown: Found }): ReactElement {
  const { fresh, leaving, finishing, searching } = shown;
  const lacking = fresh.filter((seat) => seat.person.entry?.state !== "ready").length;
  const unsigned = leaving.filter((seat) => !seat.person.exit?.signed).length;
  const undecided = finishing.filter((seat) => seat.kind === "finishing").length;
  return (
    <>
      <Fold
        amount={fresh.length}
        aside={<Counted amount={lacking} text={copyPt.renewalWithPending} tone="info" />}
        open={searching}
        title={copyPt.analyticsForecastEntrants}
      >
        <People lines={fresh.map((seat) => line(seat, entryNote(seat.person)))} />
      </Fold>
      <Fold
        amount={leaving.length}
        aside={<Counted amount={unsigned} text={copyPt.renewalUnsignedMany} tone="warning" />}
        open={searching}
        title={copyPt.analyticsForecastLeaving}
      >
        <People lines={leaving.map((seat) => leavingLine(seat))} />
      </Fold>
      <Fold
        amount={finishing.length}
        aside={<Counted amount={undecided} text={copyPt.renewalToDecide} tone="warning" />}
        open={searching}
        title={copyPt.renewalFinishing}
      >
        <People lines={finishing.map((seat) => finishingLine(seat))} />
      </Fold>
    </>
  );
}

/** Who the server holds out, and can still be put in by hand. */
function OutPart({ props, out }: { props: Props; out: Seat[] }): ReactElement {
  const { editable, added, setAdded } = props;
  return (
    <Fold amount={out.length} open title={copyPt.renewalLeftOut}>
      <People
        lines={out.map((seat) => ({
          seat,
          detail: outDetail(seat),
          end:
            editable && mayConfirm(seat.person) ? (
              <Checkbox
                aria-label={formatMessage(copyPt.renewalIncludeName, seat.person.name)}
                checked={added.has(seat.person.id)}
                onCheckedChange={(on) => setAdded(toggled(added, { ids: [seat.person.id], on }))}
              />
            ) : undefined,
        }))}
      />
    </Fold>
  );
}

/** Each part folded, opened when there is one room or a search. */
export function ReviewSections(props: Props): ReactElement {
  const shown = found(props.sections, props.query);
  const { ready, already, fresh, leaving, finishing, out, searching } = shown;
  if (searching && [ready, already, fresh, leaving, finishing, out].flat().length === 0)
    return (
      <p className="py-8 text-center text-control text-muted-foreground" role="status">
        {copyPt.renewalNobodyFound}
      </p>
    );
  return (
    <div key={String(searching)}>
      <StayParts props={props} shown={shown} />
      <ChangeParts shown={shown} />
      <OutPart out={out} props={props} />
    </div>
  );
}

type Record = {
  roomIds: string[] | null;
  studentIds: string[] | null;
  confirmedIds: string[];
  pendingIds: string[];
};

function whereOf(record: Record, rooms: readonly Room[]): string {
  if (record.roomIds) {
    const ids = record.roomIds;
    return rooms
      .filter((room) => ids.includes(room.id))
      .map((room) => `${roomTitle(room)}, ${roomSchedule(room)}`)
      .join("; ");
  }
  if (record.studentIds) return formatMessage(copyPt.formatStudents, record.studentIds.length);
  return copyPt.theWholeSchool;
}

/** A review as it was recorded: where it looked, and who was confirmed or still open then. */
export function RecordSections({
  record,
  people,
  rooms,
}: {
  record: Record;
  people: readonly Person[];
  rooms: readonly Room[];
}): ReactElement {
  const names = new Map(people.map((person) => [person.studentId, person.name]));
  const list = (ids: string[]): string[] =>
    ids
      .map((id) => names.get(id) ?? "")
      .filter(Boolean)
      .toSorted((first, second) => first.localeCompare(second, "pt-BR"));
  const parts = [
    { title: copyPt.renewalAlreadyConfirmed, names: list(record.confirmedIds) },
    { title: copyPt.toConfirm, names: list(record.pendingIds) },
  ];
  return (
    <div className="lz-arrive grid gap-2 pt-2">
      <p className="text-control text-muted-foreground">{whereOf(record, rooms)}</p>
      {parts.map((part) => (
        <Fold key={part.title} amount={part.names.length} open={false} title={part.title}>
          <ul className="grid gap-x-8 sm:grid-cols-2">
            {part.names.map((name, index) => (
              <li key={`${name}-${String(index)}`} className="flex h-9 items-center text-control">
                {name}
              </li>
            ))}
          </ul>
        </Fold>
      ))}
    </div>
  );
}
